import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import {
  type ElementIndex,
  type Model,
  type Structure,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type { AlignMethod, ComparisonSummary, ResiduePair, Superposition } from '../../types';
import type { Matches } from './carry-over';
import { locateIn, type Spot } from './measurements';
import { refOf, type ResidueAtoms } from './residue-list';
import type { Values } from './schemes';
import type { Matched } from './superposition';

/** Which residues of two objects belong together. It holds for as long as both are there. */
export interface Comparison {
  readonly by: AlignMethod;
  /** Numbers of the objects. */
  readonly mobile: number;
  readonly target: number;
  readonly result: Superposition;
  /** Each residue by the atom that stands for it. */
  readonly pairs: readonly {
    readonly mobile: Spot;
    readonly target: Spot;
    readonly identical: boolean;
  }[];
}

interface Subject {
  readonly id: number;
  readonly name: string;
  readonly structure: Structure;
}

const TRACE = /^(CA|C4')$/;

/** The atom of a residue whose place stands for it: Cα, or C4' in nucleic acids. */
export function traceOf({ unit, atoms }: ResidueAtoms): ElementIndex | undefined {
  const { label_atom_id: names } = unit.model.atomicHierarchy.atoms;
  return atoms.find((atom) => TRACE.test(names.value(atom)));
}

export function compared(
  about: Pick<Comparison, 'by' | 'mobile' | 'target' | 'result'>,
  matched: readonly Matched[],
): Comparison {
  const spot = (object: number, residue: ResidueAtoms): Spot => ({
    object,
    copy: residue.unit.conformation.operator.name,
    atom: traceOf(residue) ?? residue.atoms[0]!,
  });
  const pairs = matched.map(({ mobile, target, identical }) => ({
    mobile: spot(about.mobile, mobile),
    target: spot(about.target, target),
    identical,
  }));
  return { ...about, pairs };
}

/** The same after an object has other atoms, or null if it is gone. */
export function carryComparison(
  comparison: Comparison | null,
  object: number,
  matches: Matches | null,
): Comparison | null {
  if (!comparison || (comparison.mobile !== object && comparison.target !== object)) {
    return comparison;
  }
  if (!matches) return null;
  const moved = new Map<number, number>();
  matches.forEach((old, atom) => {
    if (old >= 0) moved.set(old, atom);
  });
  const next = (spot: Spot): Spot | null => {
    if (spot.object !== object) return spot;
    const atom = moved.get(spot.atom);
    return atom === undefined ? null : { ...spot, atom };
  };
  const pairs = comparison.pairs.flatMap((pair) => {
    const [mobile, target] = [next(pair.mobile), next(pair.target)];
    return mobile && target ? [{ ...pair, mobile, target }] : [];
  });
  return pairs.length > 0 ? { ...comparison, pairs } : null;
}

interface Place {
  readonly unit: Unit.Atomic;
  readonly element: ElementIndex;
}

/** Where the residues of each pair are now, without those that the scene lacks. */
function placesOf({ pairs }: Comparison, subjects: readonly Subject[]) {
  const locate = locateIn(new Map(subjects.map(({ id, structure }) => [id, structure])));
  const at = (spot: Spot): Place | null => {
    const found = locate(spot);
    return found && Unit.isAtomic(found.unit) ? { unit: found.unit, element: found.element } : null;
  };
  return pairs.flatMap(({ mobile, target, identical }) => {
    const [one, other] = [at(mobile), at(target)];
    return one && other
      ? [{ mobile: one, target: other, identical, distance: distanceOf(one, other) }]
      : [];
  });
}

function distanceOf(...ends: [Place, Place]): number | null {
  const [a, b] = ends.map(({ unit, element }) => {
    const { label_atom_id: names } = unit.model.atomicHierarchy.atoms;
    if (!TRACE.test(names.value(element))) return null;
    return unit.conformation.position(element, Vec3());
  }) as [Vec3 | null, Vec3 | null];
  return a && b ? Vec3.distance(a, b) : null;
}

/** Null if there is nothing left to compare. */
export function summaryOf(
  comparison: Comparison,
  subjects: readonly Subject[],
): ComparisonSummary | null {
  const [mobile, target] = [comparison.mobile, comparison.target].map((id) =>
    subjects.find((one) => one.id === id),
  );
  if (!mobile || !target) return null;
  const pairs = placesOf(comparison, [mobile, target]).map((pair): ResiduePair => ({
    mobile: refOf(mobile.name, mobile.structure, pair.mobile.unit, pair.mobile.element),
    target: refOf(target.name, target.structure, pair.target.unit, pair.target.element),
    identical: pair.identical,
    distance: pair.distance,
  }));
  if (pairs.length === 0) return null;
  const { by, result } = comparison;
  return { by, mobile: mobile.name, target: target.name, result, pairs };
}

/** For each atom of both objects, how far its residue is from the other one. */
export function deviationsOf(comparison: Comparison, subjects: readonly Subject[]): Values {
  const values = new Map<Model, Float32Array>();
  const write = ({ unit, element }: Place, distance: number) => {
    const { model } = unit;
    const { atoms, residueAtomSegments } = model.atomicHierarchy;
    let table = values.get(model);
    if (!table) values.set(model, (table = new Float32Array(atoms._rowCount).fill(NaN)));
    const { offsets, index } = residueAtomSegments;
    const residue = index[element]!;
    table.fill(distance, offsets[residue], offsets[residue + 1]);
  };
  for (const { mobile, target, distance } of placesOf(comparison, subjects)) {
    if (distance === null) continue;
    write(mobile, distance);
    write(target, distance);
  }
  return values;
}
