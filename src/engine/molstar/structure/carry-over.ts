import { OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import {
  type ElementIndex,
  type Model,
  type Structure,
  type StructureElement,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type { Representation } from '../../types';
import { Atoms } from './atoms';

/** For each representation, one flag per atom of a model: 1 where it is drawn. */
export type Shown = ReadonlyMap<Representation, Uint8Array>;

/** For each atom of `to`, the index of the same atom in `from`, or -1. */
export type Matches = Int32Array;

/**
 * Pair up the atoms of two models, by position when the models list the same atoms and by name
 * otherwise. Null when they are different molecules, as the entries of an SDF library can be.
 */
export function matchAtoms(from: Model, to: Model): Matches | null {
  const count = to.atomicHierarchy.atoms._rowCount;
  const matches = new Int32Array(count);
  if (from === to) return matches.map((_, atom) => atom);

  const [fromKey, toKey] = [keyOf(from), keyOf(to)];
  let same = from.atomicHierarchy.atoms._rowCount === count;
  for (let atom = 0; same && atom < count; atom++) {
    matches[atom] = atom;
    same = fromKey(atom) === toKey(atom);
  }
  if (same) return matches;

  const byKey = new Map<string, number>();
  for (let atom = 0; atom < from.atomicHierarchy.atoms._rowCount; atom++) {
    byKey.set(fromKey(atom), atom);
  }
  let found = 0;
  for (let atom = 0; atom < count; atom++) {
    matches[atom] = byKey.get(toKey(atom)) ?? -1;
    if (matches[atom]! >= 0) found++;
  }
  return found * 2 >= count ? matches : null;
}

function keyOf(model: Model): (atom: number) => string {
  const { atoms, residues, chains, residueAtomSegments, chainAtomSegments } = model.atomicHierarchy;
  return (index) => {
    const atom = index as ElementIndex;
    const residue = residueAtomSegments.index[atom]!;
    return [
      chains.auth_asym_id.value(chainAtomSegments.index[atom]!),
      residues.auth_seq_id.value(residue),
      residues.pdbx_PDB_ins_code.value(residue),
      atoms.auth_comp_id.value(atom),
      atoms.auth_atom_id.value(atom),
      atoms.label_alt_id.value(atom),
    ].join('/');
  };
}

/**
 * What is drawn of `structure`, atom by atom. An assembly can leave out part of its model; those
 * atoms keep what `before` says, so that they come back as they were.
 */
export function shownIn(
  structure: Structure,
  layers: Iterable<readonly [Representation, Atoms]>,
  before: Shown,
): Shown {
  const count = structure.models[0]!.atomicHierarchy.atoms._rowCount;
  const present = flagsOf(Atoms.all(structure), count);
  const shown = new Map<Representation, Uint8Array>();
  for (const [representation, flags] of before) {
    shown.set(
      representation,
      flags.map((flag, atom) => flag & (present[atom]! ^ 1)),
    );
  }
  for (const [representation, atoms] of layers) {
    const absent = shown.get(representation);
    const drawn = flagsOf(atoms, count);
    shown.set(representation, absent ? drawn.map((flag, atom) => flag | absent[atom]!) : drawn);
  }
  return shown;
}

export function carryShown(shown: Shown, matches: Matches): Shown {
  return new Map(
    [...shown].map(([representation, flags]) => [
      representation,
      Uint8Array.from(matches, (atom) => (atom < 0 ? 0 : flags[atom]!)),
    ]),
  );
}

function flagsOf(atoms: Atoms, count: number): Uint8Array {
  const flags = new Uint8Array(count);
  for (const { unit, indices } of atoms.elements) {
    if (Unit.isAtomic(unit))
      OrderedSet.forEach(indices, (i) => void (flags[unit.elements[i]!] = 1));
  }
  return flags;
}

/** The atoms of `structure` that are flagged in its model, in every copy of the model. */
export function atomsFlagged(structure: Structure, flags: Uint8Array): Atoms {
  return atomsFlaggedIn(structure, () => flags);
}

/** The same, with flags that can differ between the copies. */
export function atomsFlaggedIn(
  structure: Structure,
  flagsFor: (unit: Unit) => Uint8Array | undefined,
): Atoms {
  const elements: { unit: Unit; indices: OrderedSet<StructureElement.UnitIndex> }[] = [];
  for (const unit of structure.units) {
    const flags = flagsFor(unit);
    if (!flags || !Unit.isAtomic(unit)) continue;
    const indices: number[] = [];
    for (let i = 0; i < unit.elements.length; i++) if (flags[unit.elements[i]!]) indices.push(i);
    if (indices.length === 0) continue;
    const sorted = SortedArray.ofSortedArray<StructureElement.UnitIndex>(indices);
    elements.push({ unit, indices: OrderedSet.ofSortedArray(sorted) });
  }
  return Atoms(structure, elements);
}
