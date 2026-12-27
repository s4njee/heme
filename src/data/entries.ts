import type { StructureFormat, StructureSource } from '../engine';
import { download, DownloadError, type OnProgress } from './download';

/** Something public that Heme can download, told apart by the form of its ID. */
export interface Entry {
  readonly kind: 'pdb' | 'alphafold' | 'ligand';
  /** Written the way its database writes it. */
  readonly id: string;
}

/** Classic four-character ids, and the longer `pdb_0000xxxx` form that is replacing them. */
const PDB = /^(?:[1-9][a-z0-9]{3}|pdb_[a-z0-9]{8})$/i;
/** A UniProt accession, also as part of a name like AF-P69905-F1. */
const UNIPROT =
  /^(?:af-)?([opq]\d[a-z0-9]{3}\d|[a-nr-z]\d(?:[a-z][a-z0-9]{2}\d){1,2})(?:-f1(?:-model_v\d+)?)?$/i;
/** A chemical component. The five-character ones all begin with A1. */
const LIGAND = /^(?:[a-z0-9]{1,3}|a1[a-z0-9]{3})$/i;

export function identify(text: string): Entry | null {
  const id = text.trim();
  if (PDB.test(id)) return { kind: 'pdb', id: id.length === 4 ? id.toUpperCase() : id };
  const accession = UNIPROT.exec(id)?.[1];
  if (accession) return { kind: 'alphafold', id: accession.toUpperCase() };
  if (LIGAND.test(id)) return { kind: 'ligand', id: id.toUpperCase() };
  return null;
}

interface Location {
  readonly url: string;
  readonly format: StructureFormat;
  readonly title?: string;
}

export async function fetchEntry(
  { kind, id }: Entry,
  onProgress?: OnProgress,
): Promise<StructureSource> {
  switch (kind) {
    case 'pdb':
      return fetchFirst(() => pdbLocations(id), {
        missing: `The PDB has no entry “${id}”. Check the ID, or search by name.`,
        unreachable: `Couldn’t reach the PDB to download “${id}”.`,
        onProgress,
      });
    case 'alphafold':
      return fetchFirst(() => alphaFoldLocations(id), {
        missing: `AlphaFold DB has no model for “${id}”. It leaves out very long proteins and viruses. Check the accession at uniprot.org.`,
        unreachable: `Couldn’t reach AlphaFold DB to download “${id}”.`,
        onProgress,
      });
    case 'ligand':
      return fetchFirst(() => ligandLocations(id), {
        missing: `The PDB has no ligand “${id}”. Ligand IDs have up to three characters, like HEM or ATP.`,
        unreachable: `Couldn’t reach the PDB to download the ligand “${id}”.`,
        onProgress,
      });
  }
}

/** BinaryCIF first, because it is several times smaller; plain mmCIF if that isn't available. */
function pdbLocations(id: string): Location[] {
  const file = id.toLowerCase();
  return [
    { url: `https://models.rcsb.org/${file}.bcif`, format: 'bcif' },
    { url: `https://files.rcsb.org/download/${file}.cif`, format: 'mmcif' },
  ];
}

/** Idealized coordinates, or those from an entry for the few ligands that have no ideal ones. */
function ligandLocations(id: string): Location[] {
  const file = (kind: string) => `https://files.rcsb.org/ligands/download/${id}_${kind}.sdf`;
  return [
    { url: file('ideal'), format: 'sdf' },
    { url: file('model'), format: 'sdf' },
  ];
}

/** File names carry a version number, so ask for the current ones. */
async function alphaFoldLocations(accession: string): Promise<Location[]> {
  const answer = await download(`https://alphafold.ebi.ac.uk/api/prediction/${accession}`);
  if (!answer) return [];
  const [model] = JSON.parse(new TextDecoder().decode(answer)) as {
    uniprotDescription?: string;
    bcifUrl?: string;
    cifUrl?: string;
  }[];
  const title = `${model?.uniprotDescription ?? accession}, predicted by AlphaFold`;
  const locations: Location[] = [];
  if (model?.bcifUrl) locations.push({ url: model.bcifUrl, format: 'bcif', title });
  if (model?.cifUrl) locations.push({ url: model.cifUrl, format: 'mmcif', title });
  return locations;
}

async function fetchFirst(
  locations: () => Promise<Location[]> | Location[],
  options: { missing: string; unreachable: string; onProgress: OnProgress | undefined },
): Promise<StructureSource> {
  let isMissing = false;
  let cause: unknown;
  try {
    const choices = await locations();
    isMissing = choices.length === 0;
    for (const { url, ...about } of choices) {
      try {
        const data = await download(url, options.onProgress);
        if (data) return { data, ...about };
        isMissing = true;
      } catch (error) {
        cause = error;
      }
    }
  } catch (error) {
    cause = error;
  }
  if (isMissing) throw new DownloadError(options.missing);
  throw new DownloadError(`${options.unreachable} Check your connection and try again.`, { cause });
}
