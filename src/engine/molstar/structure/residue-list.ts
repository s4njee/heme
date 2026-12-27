import {
  type ElementIndex,
  type Structure,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { type OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import type { ResidueRef } from '../../types';
import { Atoms, copyOf, countCopies } from './atoms';
import type { Place } from './measurements';

/** A place together with what its object is called. */
export interface NamedPlace extends Place {
  readonly name: string;
}

/** The atoms of a selection that are in one residue. */
export interface ResidueAtoms {
  /** The object's number, the copy and the residue's place in its model. */
  readonly key: string;
  readonly ref: ResidueRef;
  readonly structure: Structure;
  readonly unit: Unit.Atomic;
  readonly residue: number;
  readonly atoms: readonly ElementIndex[];
}

export const residueKey = (object: number, unit: Unit.Atomic, atom: ElementIndex) =>
  `${object}/${unit.conformation.operator.name}/${unit.residueIndex[atom]}`;

/** Chain by chain, in the order of their names: files and Mol* have orders of their own. */
export function residuesIn(places: readonly NamedPlace[]): ResidueAtoms[] {
  return places.flatMap(({ object, name, atoms }) => {
    const found: (ResidueAtoms & { atoms: ElementIndex[] })[] = [];
    let last = '';
    Atoms.forEachLocation(atoms, ({ unit, element }) => {
      if (!Unit.isAtomic(unit)) return;
      const key = residueKey(object, unit, element);
      if (key !== last) {
        const { structure } = atoms;
        const ref = refOf(name, structure, unit, element);
        found.push({ key, ref, structure, unit, residue: unit.residueIndex[element]!, atoms: [] });
      }
      last = key;
      found.at(-1)!.atoms.push(element);
    });
    return found.sort((a, b) => inOrder(a.ref, b.ref));
  });
}

export const inOrder = (a: ResidueRef, b: ResidueRef): number =>
  (a.copy ?? 0) - (b.copy ?? 0) || inAlphabet.compare(a.chain, b.chain) || a.atom - b.atom;
const inAlphabet = new Intl.Collator('en', { numeric: true });

export function refOf(
  object: string,
  structure: Structure,
  unit: Unit.Atomic,
  element: ElementIndex,
): ResidueRef {
  const location = locationOf(structure, unit, element);
  const { offsets, index } = unit.model.atomicHierarchy.residueAtomSegments;
  return {
    object,
    copy: countCopies(structure) > 1 ? copyOf(structure, unit) : null,
    chain: Props.chain.auth_asym_id(location),
    residueName: Props.atom.auth_comp_id(location),
    residueNumber: `${Props.residue.auth_seq_id(location)}${Props.residue.pdbx_PDB_ins_code(location)}`,
    atom: offsets[index[element]!]!,
  };
}

export const locationOf = (structure: Structure, unit: Unit, element: ElementIndex) =>
  StructureElement.Location.create(structure, unit, element);

/** Only these atoms of one copy of an object, as something that can be selected. */
export function atomsOf(
  structure: Structure,
  unit: Unit.Atomic,
  elements: readonly ElementIndex[],
): Atoms {
  const indices = SortedArray.ofUnsortedArray(
    elements.map((element) => SortedArray.indexOf(unit.elements, element)),
  ) as unknown as OrderedSet<StructureElement.UnitIndex>;
  return Atoms(structure, [{ unit, indices }]);
}
