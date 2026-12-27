import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import {
  type Model,
  type Structure,
  StructureElement,
  StructureProperties as Props,
} from 'molstar/lib/mol-model/structure';
import type { ObjectSummary } from '../../types';
import { sentenceCase } from '../../../util/text';
import { assembliesOf } from './assemblies';
import { Atoms, type AtomClass } from './atoms';
import { experimentOf } from './experiment';
import { peculiaritiesOf } from './peculiarities';
import { isPredicted } from './residues';

export type StaticSummary = Omit<
  ObjectSummary,
  | 'name'
  | 'enabled'
  | 'polymerRepresentations'
  | 'states'
  | 'state'
  | 'assembly'
  | 'unitCell'
  | 'drawing'
  | 'legends'
  | 'parts'
  | 'group'
  | 'allStates'
>;

/** `whole` is false when atoms of the model were left out for good. */
export function summarize(
  structure: Structure,
  classes: Record<AtomClass, Atoms>,
  whole = true,
): StaticSummary {
  const chains = new Map<string, number>();
  const copies = new Set<string>();
  let residues = 0;
  let last = '';
  Atoms.forEachLocation(classes.polymer, (location) => {
    const chain = Props.chain.auth_asym_id(location);
    chains.set(chain, Math.min(chains.get(chain) ?? Infinity, Props.atom.sourceIndex(location)));
    copies.add(`${location.unit.conformation.operator.name}/${chain}`);
    const key = `${location.unit.id}/${Props.residue.key(location)}`;
    if (key !== last) residues++;
    last = key;
  });
  return {
    title: titleOf(structure.models[0]),
    atoms: structure.elementCount,
    residues,
    // Mol* sorts atoms by entity; the file's own order is what people expect.
    chains: [...chains].sort(([, a], [, b]) => a - b).map(([chain]) => chain),
    chainCount: copies.size,
    ligands: componentIds(classes.ligand, classes.ion),
    waters: countResidues(classes.water),
    assemblies: assembliesOf(structure.models[0]!),
    predicted: isPredicted(structure.models[0]!),
    experiment: experimentOf(structure.models[0]!),
    ...peculiaritiesOf(structure.models[0]!, whole ? undefined : presentIn(structure)),
  };
}

function presentIn(structure: Structure): Uint8Array {
  const flags = new Uint8Array(structure.models[0]!.atomicHierarchy.atoms._rowCount);
  Atoms.forEachLocation(Atoms.all(structure), ({ element }) => void (flags[element] = 1));
  return flags;
}

function componentIds(...sets: Atoms[]): string[] {
  const ids = new Set<string>();
  for (const atoms of sets) {
    Atoms.forEachLocation(atoms, (location) => void ids.add(Props.atom.auth_comp_id(location)));
  }
  return [...ids];
}

function countResidues(atoms: Atoms): number {
  const keys = new Set<string>();
  Atoms.forEachLocation(atoms, (location: StructureElement.Location) => {
    keys.add(`${location.unit.id}/${Props.residue.key(location)}`);
  });
  return keys.size;
}

function titleOf(model: Model | undefined): string {
  if (!model) return '';
  if (MmcifFormat.is(model.sourceData)) {
    const { struct } = model.sourceData.data.db;
    if (struct._rowCount > 0) return sentenceCase(struct.title.value(0));
  }
  return model.label;
}

/** The TITLE records of a PDB file, which Mol* leaves out. */
export function titleOfPdb(text: string): string {
  const lines = text.slice(0, 20_000).matchAll(/^TITLE.{5}(.*)$/gm);
  const title = Array.from(lines, ([, part]) => part!.trim()).join(' ');
  return sentenceCase(title.trim());
}
