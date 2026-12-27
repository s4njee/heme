import { download, DownloadError, type OnProgress } from './download';

/** A map that a density server has, for an entry that was measured in a crystal or by cryo-EM. */
export interface MapSource {
  readonly kind: 'x-ray' | 'em';
  /** A PDB ID such as 1mbo, or an EMDB one such as emd-11638. */
  readonly id: string;
  /** Where the authors of a cryo-EM map suggest drawing it, in the map's own units. */
  readonly level: number | null;
}

type Point = readonly [number, number, number];

/** Corners in the coordinates of the entry's file, in ångströms. */
export interface Box {
  readonly low: Point;
  readonly high: Point;
}

/** Both serve the same maps. The second is asked only when the first can't be reached. */
const SERVERS = {
  'x-ray': ['https://maps.rcsb.org/x-ray/', 'https://www.ebi.ac.uk/pdbe/densities/x-ray/'],
  em: ['https://maps.rcsb.org/em/', 'https://www.ebi.ac.uk/pdbe/densities/emd/'],
} as const;

/** How finely to sample, from 0 to 6. The server lowers it for a big box, never raises it. */
const DETAIL = { box: 3, whole: 1 } as const;

interface Answer {
  data?: {
    entry: {
      exptl?: { method?: string }[] | null;
      rcsb_accession_info?: { has_released_experimental_data?: string | null } | null;
      rcsb_entry_container_identifiers?: { emdb_ids?: string[] | null } | null;
    } | null;
  };
}

const QUESTION = `query($id: String!) { entry(entry_id: $id) {
  exptl { method }
  rcsb_accession_info { has_released_experimental_data }
  rcsb_entry_container_identifiers { emdb_ids }
} }`;

/** Downloads to keep, since rebuilding a scene or changing its look asks for the same ones. */
const MOST_KEPT = 12;
const sources = new Map<string, Promise<MapSource>>();
const maps = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

export function forgetMaps(): void {
  sources.clear();
  maps.clear();
}

/** What `make` gave for `key` before, unless that failed. */
function kept<T>(all: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  const known = all.get(key);
  if (known) return known;
  const made = make();
  all.set(key, made);
  if (all.size > MOST_KEPT) all.delete(all.keys().next().value!);
  made.catch(() => all.delete(key));
  return made;
}

/** The map behind a PDB entry. When there is none, the error says why. */
export const findMap = (pdbId: string): Promise<MapSource> =>
  kept(sources, pdbId.toUpperCase(), () => lookUp(pdbId.toUpperCase()));

async function lookUp(id: string): Promise<MapSource> {
  let answer: Answer;
  try {
    const response = await fetch('https://data.rcsb.org/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUESTION, variables: { id } }),
    });
    if (!response.ok) throw new Error(`The PDB answered with status ${response.status}`);
    answer = (await response.json()) as Answer;
  } catch (cause) {
    throw new DownloadError(
      `Couldn’t reach the PDB to look for a map of ${id}. Check your connection and try again.`,
      { cause },
    );
  }

  const entry = answer.data?.entry;
  if (!entry) throw new DownloadError(`The PDB has no entry “${id}”.`);
  const methods = (entry.exptl ?? []).map(({ method }) => method ?? '').join(', ');
  const emdb = entry.rcsb_entry_container_identifiers?.emdb_ids?.[0];
  if (/electron microscopy/i.test(methods) && emdb) {
    return { kind: 'em', id: emdb.toLowerCase(), level: await suggestedLevel(emdb) };
  }
  if (!/x-ray/i.test(methods)) {
    throw new DownloadError(
      /nmr/i.test(methods)
        ? `${id} was measured by NMR, which gives distances between atoms and no density map.`
        : `${id} has no density map that Heme can show.`,
    );
  }
  if (entry.rcsb_accession_info?.has_released_experimental_data !== 'Y') {
    throw new DownloadError(
      `${id} has no density map, because only its coordinates were deposited. The PDB has asked for the measurements too since 2008.`,
    );
  }
  return { kind: 'x-ray', id: id.toLowerCase(), level: null };
}

/** The contour level that the authors of a map gave EMDB. A map can be drawn without it. */
async function suggestedLevel(emdb: string): Promise<number | null> {
  try {
    const answer = await download(`https://www.ebi.ac.uk/emdb/api/entry/map/${emdb}`);
    if (!answer) return null;
    const { map } = JSON.parse(new TextDecoder().decode(answer)) as {
      map?: { contour_list?: { contour?: { primary?: boolean; level?: number }[] } };
    };
    const contours = map?.contour_list?.contour ?? [];
    return (contours.find(({ primary }) => primary) ?? contours[0])?.level ?? null;
  } catch {
    return null;
  }
}

/** The part of a map inside `box` as BinaryCIF, or a coarser view of all of it without one. */
export function fetchMap(
  { kind, id }: MapSource,
  box: Box | null,
  onProgress?: OnProgress,
): Promise<Uint8Array<ArrayBuffer>> {
  const corner = (point: Point) => point.map((value) => value.toFixed(3)).join(',');
  const path = box
    ? `${id}/box/${corner(box.low)}/${corner(box.high)}?detail=${DETAIL.box}&encoding=bcif`
    : `${id}/cell?detail=${DETAIL.whole}&encoding=bcif`;
  return kept(maps, `${kind}/${path}`, () => fetchFrom(kind, id, path, onProgress));
}

async function fetchFrom(
  kind: MapSource['kind'],
  id: string,
  path: string,
  onProgress?: OnProgress,
): Promise<Uint8Array<ArrayBuffer>> {
  let cause: unknown;
  for (const server of SERVERS[kind]) {
    try {
      const data = await download(server + path, onProgress);
      if (data) return data;
      throw new DownloadError(`The density server has no map for ${id.toUpperCase()}.`);
    } catch (error) {
      if (error instanceof DownloadError) throw error;
      cause = error;
    }
  }
  throw new DownloadError(
    `Couldn’t reach the density server for the map of ${id.toUpperCase()}. Check your connection and try again.`,
    { cause },
  );
}
