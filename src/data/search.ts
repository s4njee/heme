import { sentenceCase } from '../util/text';
import { DownloadError } from './download';
import { identify } from './entries';

/** What people need to choose between entries. */
export interface EntrySummary {
  readonly id: string;
  readonly title: string;
  /** Scientific name; empty for synthetic molecules. */
  readonly organism: string;
  readonly method: string;
  /** Ångströms; null for methods without one, such as NMR. */
  readonly resolution: number | null;
}

const ROWS = 12;

const DETAILS = `query($ids: [String!]!) {
  entries(entry_ids: $ids) {
    rcsb_id
    struct { title }
    exptl { method }
    rcsb_entry_info { resolution_combined }
    polymer_entities { rcsb_entity_source_organism { ncbi_scientific_name } }
  }
}`;

interface Details {
  rcsb_id: string;
  struct: { title: string | null } | null;
  exptl: { method: string }[] | null;
  rcsb_entry_info: { resolution_combined: number[] | null } | null;
  polymer_entities:
    { rcsb_entity_source_organism: { ncbi_scientific_name: string | null }[] | null }[] | null;
}

/** Entries of the PDB that match `text`, best first. A PDB ID finds that entry. */
export async function searchEntries(text: string): Promise<EntrySummary[]> {
  try {
    const entry = identify(text);
    const ids = entry?.kind === 'pdb' ? [entry.id.toUpperCase()] : await findIds(text);
    return ids.length > 0 ? await describe(ids) : [];
  } catch (cause) {
    throw new DownloadError('Couldn’t reach the PDB to search it. Check your connection.', {
      cause,
    });
  }
}

async function findIds(text: string): Promise<string[]> {
  const answer = await get('https://search.rcsb.org/rcsbsearch/v2/query', {
    json: JSON.stringify({
      query: { type: 'terminal', service: 'full_text', parameters: { value: text } },
      return_type: 'entry',
      request_options: { paginate: { start: 0, rows: ROWS } },
    }),
  });
  const found = answer as { result_set: { identifier: string }[] } | null;
  return found?.result_set.map(({ identifier }) => identifier) ?? [];
}

async function describe(ids: readonly string[]): Promise<EntrySummary[]> {
  const answer = await get('https://data.rcsb.org/graphql', {
    query: DETAILS,
    variables: JSON.stringify({ ids }),
  });
  const entries = (answer as { data: { entries: (Details | null)[] | null } }).data.entries ?? [];
  const byId = new Map(entries.flatMap((entry) => (entry ? [[entry.rcsb_id, entry]] : [])));
  // The answer comes in its own order; keep the order of the search.
  return ids.flatMap((id) => {
    const entry = byId.get(id);
    return entry ? [summaryOf(entry)] : [];
  });
}

function summaryOf(entry: Details): EntrySummary {
  const organisms = entry.polymer_entities
    ?.flatMap((entity) => entity.rcsb_entity_source_organism ?? [])
    .flatMap((organism) => organism.ncbi_scientific_name ?? []);
  return {
    id: entry.rcsb_id,
    title: sentenceCase(entry.struct?.title ?? ''),
    organism: [...new Set(organisms)].slice(0, 2).join(', '),
    method: methodName(entry.exptl?.[0]?.method ?? ''),
    resolution: entry.rcsb_entry_info?.resolution_combined?.[0] ?? null,
  };
}

function methodName(method: string): string {
  switch (method) {
    case 'X-RAY DIFFRACTION':
      return 'X-ray';
    case 'SOLUTION NMR':
    case 'SOLID-STATE NMR':
      return 'NMR';
    case 'ELECTRON MICROSCOPY':
      return 'Cryo-EM';
    default:
      return sentenceCase(method);
  }
}

async function get(url: string, params: Record<string, string>): Promise<unknown> {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`);
  if (!response.ok) throw new Error(`${url} answered with status ${response.status}`);
  // The search says “no content” when nothing matches.
  return response.status === 204 ? null : response.json();
}
