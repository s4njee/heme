import { OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import {
  type Structure,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type { AtomInfo } from '../../types';
import { alternatesAt } from './peculiarities';
import { residueSize } from './residues';

export type Atoms = StructureElement.Loci;
export const Atoms = StructureElement.Loci;

export type AtomClass = 'polymer' | 'ligand' | 'ion' | 'water';

/** Sort every atom into polymer, ligand, ion or water, going by the file's entities. */
export function classifyAtoms(structure: Structure): Record<AtomClass, Atoms> {
  type Elements = { unit: Unit; indices: OrderedSet<StructureElement.UnitIndex> }[];
  const found: Record<AtomClass, Elements> = { polymer: [], ligand: [], ion: [], water: [] };
  const location = StructureElement.Location.create(structure);

  for (const unit of structure.units) {
    location.unit = unit;
    const indices: Record<AtomClass, number[]> = { polymer: [], ligand: [], ion: [], water: [] };
    for (let i = 0; i < unit.elements.length; i++) {
      location.element = unit.elements[i]!;
      indices[classOf(location)].push(i);
    }
    for (const key of Object.keys(indices) as AtomClass[]) {
      if (indices[key].length === 0) continue;
      const sorted = SortedArray.ofSortedArray<StructureElement.UnitIndex>(indices[key]);
      found[key].push({ unit, indices: OrderedSet.ofSortedArray(sorted) });
    }
  }
  return {
    polymer: Atoms(structure, found.polymer),
    ligand: Atoms(structure, found.ligand),
    ion: Atoms(structure, found.ion),
    water: Atoms(structure, found.water),
  };
}

export function classOf(location: StructureElement.Location): AtomClass {
  switch (Props.entity.type(location)) {
    case 'polymer':
      return 'polymer';
    case 'water':
      return 'water';
    default:
      return residueSize(location) === 1 ? 'ion' : 'ligand';
  }
}

const copies = new WeakMap<Structure, ReadonlyMap<string, number>>();

/** An assembly repeats what the file lists. Each copy has a number, from 1. */
function numberCopies(structure: Structure): ReadonlyMap<string, number> {
  const known = copies.get(structure);
  if (known) return known;
  const numbers = new Map<string, number>();
  for (const { conformation } of structure.units) {
    const { name } = conformation.operator;
    if (!numbers.has(name)) numbers.set(name, numbers.size + 1);
  }
  copies.set(structure, numbers);
  return numbers;
}

export function countCopies(structure: Structure): number {
  return numberCopies(structure).size;
}

export function copyOf(structure: Structure, unit: Unit): number {
  return numberCopies(structure).get(unit.conformation.operator.name) ?? 1;
}

export function describeAtom(object: string, model: number, atoms: Atoms): AtomInfo | null {
  const location = Atoms.getFirstLocation(atoms);
  if (!location) return null;
  const single = Atoms.size(atoms) === 1;
  const atomic = Unit.isAtomic(location.unit);
  const insertion = atomic ? Props.residue.pdbx_PDB_ins_code(location) : '';
  return {
    kind: classOf(location),
    object,
    model,
    atom: location.element,
    copy: countCopies(atoms.structure) > 1 ? copyOf(atoms.structure, location.unit) : null,
    chain: Props.chain.auth_asym_id(location),
    residueName: atomic ? Props.atom.auth_comp_id(location) : '',
    residueNumber: atomic ? `${Props.residue.auth_seq_id(location)}${insertion}` : '',
    atomName: single && atomic ? Props.atom.auth_atom_id(location) : '',
    element: single && atomic ? String(Props.atom.type_symbol(location)) : '',
    alternate: single && atomic ? Props.atom.label_alt_id(location) : '',
    alternates: atomic ? alternatesAt(location.unit.model, location.element) : [],
  };
}
