import { BondType } from 'molstar/lib/mol-model/structure/model/types';
import { type Model, type Structure, Unit } from 'molstar/lib/mol-model/structure';
import type { DrawingOptions } from '../../types';
import { Atoms } from './atoms';
import { atomsFlagged, atomsFlaggedIn } from './carry-over';
import { forEachResidue, isHydrogen } from './peculiarities';

export type Filter = Pick<DrawingOptions, 'hydrogens' | 'alternate'>;

const flagged = new WeakMap<Model, Map<string, Uint8Array>>();

/**
 * One flag per atom: whether it may be drawn, given what to do with hydrogens and with atoms that
 * were seen in more than one place. Null when that leaves nothing out.
 */
export function drawableFlags(model: Model, filter: Filter): Uint8Array | null {
  if (filter.hydrogens === 'all' && filter.alternate === 'all') return null;
  const key = `${filter.hydrogens}/${filter.alternate}`;
  let known = flagged.get(model);
  if (!known) flagged.set(model, (known = new Map()));
  const before = known.get(key);
  if (before) return before;
  const flags = new Uint8Array(model.atomicHierarchy.atoms._rowCount).fill(1);
  if (filter.alternate !== 'all') leaveOutAlternates(model, filter.alternate, flags);
  if (filter.hydrogens !== 'all') leaveOutHydrogens(model, filter.hydrogens === 'polar', flags);
  known.set(key, flags);
  return flags;
}

/** The part of `atoms` that may be drawn. */
export function drawable(atoms: Atoms, filter: Filter): Atoms {
  const model = atoms.structure.models[0];
  const flags = model && drawableFlags(model, filter);
  return flags ? Atoms.intersect(atoms, atomsFlagged(atoms.structure, flags)) : atoms;
}

/** A residue that was never seen in the wanted position is drawn in its most common one. */
function leaveOutAlternates(model: Model, wanted: string, flags: Uint8Array): void {
  const { label_alt_id: alternates } = model.atomicHierarchy.atoms;
  const { occupancy } = model.atomicConformation;
  forEachResidue(model, (first, end) => {
    const seen = new Map<string, number>();
    for (let atom = first; atom < end; atom++) {
      const id = alternates.value(atom);
      if (id) seen.set(id, Math.max(seen.get(id) ?? 0, occupancy.value(atom)));
    }
    if (seen.size === 0) return;
    const common = [...seen].reduce((best, one) => (one[1] > best[1] ? one : best));
    const chosen = seen.has(wanted) ? wanted : common[0];
    for (let atom = first; atom < end; atom++) {
      const id = alternates.value(atom);
      if (id && id !== chosen) flags[atom] = 0;
    }
  });
}

/** Hydrogens on carbon are the ones that aren't polar. Each belongs to the atom nearest to it. */
function leaveOutHydrogens(model: Model, keepPolar: boolean, flags: Uint8Array): void {
  const { type_symbol: elements } = model.atomicHierarchy.atoms;
  const { x, y, z } = model.atomicConformation;
  forEachResidue(model, (first, end) => {
    for (let atom = first; atom < end; atom++) {
      if (!isHydrogen(String(elements.value(atom)))) continue;
      let nearest = Infinity;
      let element = 'C';
      for (let other = first; keepPolar && other < end; other++) {
        const candidate = String(elements.value(other));
        if (isHydrogen(candidate)) continue;
        const apart = Math.hypot(x[atom]! - x[other]!, y[atom]! - y[other]!, z[atom]! - z[other]!);
        if (apart < nearest) [nearest, element] = [apart, candidate];
      }
      if (element === 'C') flags[atom] = 0;
    }
  });
}

const Metallic = BondType.fromNames(['metal-coordination']);
const alone = new WeakMap<Structure, Atoms>();

/** Atoms that aren't bonded to others, such as ions and the oxygens of water. */
export function loneAtoms(structure: Structure): Atoms {
  const known = alone.get(structure);
  if (known) return known;
  const flags = new Map<number, Uint8Array>();
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const own = new Uint8Array(structure.models[0]!.atomicHierarchy.atoms._rowCount);
    const { offset, b, edgeProps } = unit.bonds;
    for (let i = 0; i < unit.elements.length; i++) {
      let bonded = structure.interUnitBonds
        .getEdgeIndices(i as never, unit.id)
        .some((edge) => BondType.isCovalent(structure.interUnitBonds.edges[edge]!.props.flag));
      for (let edge = offset[i]!; !bonded && edge < offset[i + 1]!; edge++) {
        // The iron of a heme is part of it, though it isn't held covalently.
        const together =
          unit.residueIndex[unit.elements[i]!] === unit.residueIndex[unit.elements[b[edge]!]!];
        const flag = edgeProps.flags[edge]!;
        bonded = BondType.isCovalent(flag) || (together && BondType.is(flag, Metallic));
      }
      if (!bonded) own[unit.elements[i]!] = 1;
    }
    flags.set(unit.id, own);
  }
  const found = atomsFlaggedIn(structure, (unit) => flags.get(unit.id));
  alone.set(structure, found);
  return found;
}
