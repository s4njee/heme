import { type Structure, Unit } from 'molstar/lib/mol-model/structure';
import { Atoms } from './atoms';
import { atomsFlaggedIn, type Matches } from './carry-over';

/**
 * Some of the atoms of an object, in a form that can move along to another state or assembly: one
 * flag per atom for each copy of its model, by the name of the operator that made the copy.
 */
export type Flags = ReadonlyMap<string, Uint8Array>;

const copyNameOf = (unit: Unit) => unit.conformation.operator.name;

export function flagsOf(atoms: Atoms): Flags {
  const { structure } = atoms;
  const size = structure.models[0]!.atomicHierarchy.atoms._rowCount;
  const flags = new Map<string, Uint8Array>();
  for (const unit of structure.units) {
    if (!flags.has(copyNameOf(unit))) flags.set(copyNameOf(unit), new Uint8Array(size));
  }
  Atoms.forEachLocation(atoms, ({ unit, element }) => {
    if (Unit.isAtomic(unit)) flags.get(copyNameOf(unit))![element] = 1;
  });
  return flags;
}

export function isFlagged(flags: Flags, unit: Unit, atom: number): boolean {
  return flags.get(copyNameOf(unit))?.[atom] === 1;
}

/** The atoms of `structure` that are flagged. It can have lost some since. */
export function flaggedIn(structure: Structure, flags: Flags): Atoms {
  return atomsFlaggedIn(structure, (unit) => flags.get(copyNameOf(unit)));
}

/**
 * Flags for `to`, whose model's atoms correspond to the old ones by `matches`. Copies can't be told
 * apart between assemblies, so unless they are the same ones, an atom that was flagged in any of
 * them is flagged in all.
 */
export function carryFlags(
  flags: Flags,
  matches: Matches,
  to: Structure,
  sameCopies: boolean,
): Flags {
  const moved = new Map(
    Array.from(flags, ([name, copy]) => [
      name,
      Uint8Array.from(matches, (atom) => (atom < 0 ? 0 : copy[atom]!)),
    ]),
  );
  if (sameCopies) return moved;
  const every = [...moved.values()];
  const any = Uint8Array.from(matches, (_, atom) => (every.some((copy) => copy[atom]) ? 1 : 0));
  return new Map(to.units.map((unit) => [copyNameOf(unit), any]));
}
