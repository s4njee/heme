import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { SortedArray } from 'molstar/lib/mol-data/int';
import {
  type ElementIndex,
  type Structure,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { AtomWeight } from 'molstar/lib/mol-model/structure/model/properties/atomic/measures';
import {
  type DashOptions,
  EngineError,
  type MeasuredPoint,
  type MeasurementKind,
  type MeasurementSummary,
} from '../../types';
import { Atoms, copyOf, countCopies } from './atoms';
import type { Matches } from './carry-over';
import { FARTHEST_FROM_SULFUR, isContact, isPolar, type PolarAtom } from './polar';

/** One atom of an object. It stays the same one when the object shows another state. */
export interface Spot {
  /** The object's number, which outlives its name. */
  readonly object: number;
  /** The name of the operator that made the copy, in an assembly. */
  readonly copy: string;
  readonly atom: number;
}

/** Where to measure from: an atom, or the middle of several. */
export type Corner = readonly Spot[];

export interface Measurement {
  readonly name: string;
  readonly kind: MeasurementKind;
  readonly enabled: boolean;
  /** Two corners for a distance, three for an angle and four for a dihedral. */
  readonly groups: readonly (readonly Corner[])[];
  /** Whether heavier atoms count for more in the middle of several. */
  readonly byMass: boolean;
  readonly dashes: DashOptions;
  /** How far its value was dragged from its usual place. */
  readonly offset: Vec3 | null;
}

/** What to draw: dashes along each path, dots, and texts. */
export interface Drawing {
  readonly paths: readonly (readonly Vec3[])[];
  readonly dots: readonly Vec3[];
  readonly labels: readonly { readonly text: string; readonly at: Vec3 }[];
}

export const DEFAULT_DASHES: DashOptions = {
  color: 0xffff00,
  length: 0.15,
  radius: 0.07,
  labels: true,
};

/** More would only be a tangle. A large protein has a few thousand polar contacts, though. */
const MOST_PAIRS = 1000;
const MOST_CONTACTS = 10_000;

/** A place in the scene: which object, and its atoms. */
export interface Place {
  readonly object: number;
  readonly atoms: Atoms;
}

export interface Found extends Spot, PolarAtom {
  readonly at: Vec3;
}

export function spotsIn(places: readonly Place[]): Found[] {
  return places.flatMap(({ object, atoms }) => {
    const spots: Found[] = [];
    const { structure } = atoms;
    Atoms.forEachLocation(atoms, ({ unit, element }) => {
      if (!Unit.isAtomic(unit)) return;
      const at = unit.conformation.position(element, Vec3());
      const index = SortedArray.indexOf(unit.elements, element) as StructureElement.UnitIndex;
      const copy = unit.conformation.operator.name;
      spots.push({ object, copy, atom: element, at, structure, unit, index });
    });
    return spots;
  });
}

const keyOf = ({ object, copy, atom }: Spot) => `${object}/${copy}/${atom}`;
const bare = ({ object, copy, atom }: Found): Spot => ({ object, copy, atom });

/** All pairs of an atom of `from` and one of `to`, or those up to `cutoff` ångströms apart. */
export function pairsBetween(
  from: readonly Place[],
  to: readonly Place[],
  cutoff: number | undefined,
): Corner[][] {
  const [ours, theirs] = [spotsIn(from), spotsIn(to)];
  if (cutoff === undefined && ours.length * theirs.length > MOST_PAIRS) throw tooMany(MOST_PAIRS);
  const pairs = collect(ours, theirs, cutoff, MOST_PAIRS, () => true);
  if (pairs.length > 0) return pairs;
  throw new EngineError(
    'cannot-measure',
    cutoff === undefined
      ? 'Both selections are the same atom.'
      : `No two atoms of these selections are within ${cutoff} Å of each other.`,
  );
}

/** The pairs that can form a hydrogen bond. Their models went through `polarAtoms`. */
export function polarPairs(
  from: readonly Place[],
  to: readonly Place[],
  cutoff: number | undefined,
): Corner[][] {
  const [ours, theirs] = [from, to].map((places) => spotsIn(places).filter(isPolar));
  const farthest = cutoff ?? FARTHEST_FROM_SULFUR;
  const pairs = collect(ours!, theirs!, farthest, MOST_CONTACTS, (a, b, distance) =>
    isContact(a, b, distance, cutoff),
  );
  if (pairs.length > 0) return pairs;
  throw new EngineError('cannot-measure', 'There are no polar contacts between these selections.');
}

function collect(
  ours: readonly Found[],
  theirs: readonly Found[],
  cutoff: number | undefined,
  most: number,
  fits: (a: Found, b: Found, distance: number) => boolean,
): Corner[][] {
  const pairs: Corner[][] = [];
  const seen = new Set<string>();
  const both = new Set(ours.map(keyOf));
  // A selection can be measured against itself, and then every pair would come twice.
  const overlap = theirs.some((spot) => both.has(keyOf(spot)));
  const near = cutoff === undefined ? () => theirs : neighbours(theirs, cutoff);
  for (const a of ours) {
    for (const b of near(a.at)) {
      const distance = Vec3.distance(a.at, b.at);
      if ((cutoff !== undefined && distance > cutoff) || !fits(a, b, distance)) continue;
      if (overlap) {
        const [keyA, keyB] = [keyOf(a), keyOf(b)];
        if (keyA === keyB || seen.has(`${keyB} ${keyA}`)) continue;
        seen.add(`${keyA} ${keyB}`);
      }
      pairs.push([[bare(a)], [bare(b)]]);
      if (pairs.length > most) throw tooMany(most);
    }
  }
  return pairs;
}

/** Sort `spots` into cubes, so that only those around a place have to be looked at. */
export function neighbours<T extends { readonly at: Vec3 }>(
  spots: readonly T[],
  distance: number,
): (at: Vec3) => readonly T[] {
  const width = Math.max(distance, 1);
  const cube = (value: number) => Math.floor(value / width);
  const cubes = new Map<string, T[]>();
  for (const spot of spots) {
    const key = Array.from(spot.at, cube).join();
    const list = cubes.get(key);
    if (list) list.push(spot);
    else cubes.set(key, [spot]);
  }
  const steps = [-1, 0, 1];
  return (at) => {
    const [x, y, z] = Array.from(at, cube) as [number, number, number];
    return steps.flatMap((i) =>
      steps.flatMap((j) => steps.flatMap((k) => cubes.get([x + i, y + j, z + k].join()) ?? [])),
    );
  };
}

function tooMany(most: number): EngineError {
  return new EngineError(
    'cannot-measure',
    `That is more than ${most.toLocaleString('en-US')} distances. Select fewer atoms, or give a smaller cutoff.`,
  );
}

/** The one atom of `places`. */
export function onlyAtom(places: readonly Place[], selection: string): Corner {
  const [first, ...more] = spotsIn(places);
  if (first && more.length === 0) return [bare(first)];
  throw new EngineError(
    'cannot-measure',
    `“${selection}” selects ${more.length + 1} atoms. An angle needs exactly one at each corner, or mode=4 to measure from the middle of them.`,
  );
}

/** The middle of all atoms of `places`. */
export function middleOf(places: readonly Place[]): Corner {
  return spotsIn(places).map(bare);
}

type Locate = (spot: Spot) => { unit: Unit; element: ElementIndex } | null;

/** Finds atoms in the structures that objects show now. Null for those that are gone. */
export function locateIn(structures: ReadonlyMap<number, Structure>): Locate {
  const units = new Map<string, Unit[]>();
  for (const [object, structure] of structures) {
    for (const unit of structure.units) {
      const key = `${object}/${unit.conformation.operator.name}`;
      const list = units.get(key);
      if (list) list.push(unit);
      else units.set(key, [unit]);
    }
  }
  return ({ object, copy, atom }) => {
    const element = atom as ElementIndex;
    const unit = units
      .get(`${object}/${copy}`)
      ?.find(({ elements }) => contains(elements as ArrayLike<number>, atom));
    return unit ? { unit, element } : null;
  };
}

/** Where a corner is now, or null if there is nothing left of it. */
export function positionOf(corner: Corner, locate: Locate, byMass: boolean): Vec3 | null {
  const sum = Vec3();
  const at = Vec3();
  let total = 0;
  for (const spot of corner) {
    const found = locate(spot);
    if (!found) continue;
    const { unit, element } = found;
    unit.conformation.position(element, at);
    const weight =
      byMass && Unit.isAtomic(unit)
        ? AtomWeight(unit.model.atomicHierarchy.atoms.type_symbol.value(element))
        : 1;
    Vec3.scaleAndAdd(sum, sum, at, weight);
    total += weight;
  }
  return total > 0 ? Vec3.scale(sum, sum, 1 / total) : null;
}

/** What a corner is, for a table. What its atoms don’t share is left empty. */
export function describeCorner(
  corner: Corner,
  locate: Locate,
  objects: ReadonlyMap<number, { readonly name: string; readonly structure: Structure }>,
): MeasuredPoint {
  const texts = corner.flatMap((spot) => {
    const found = locate(spot);
    const object = objects.get(spot.object);
    if (!found || !object || !Unit.isAtomic(found.unit)) return [];
    const { name, structure } = object;
    const location = StructureElement.Location.create(structure, found.unit, found.element);
    const number = Props.residue.auth_seq_id(location);
    return [
      {
        object: name,
        copy: countCopies(structure) > 1 ? String(copyOf(structure, found.unit)) : '',
        chain: Props.chain.auth_asym_id(location),
        residueName: Props.atom.auth_comp_id(location),
        residueNumber: `${number}${Props.residue.pdbx_PDB_ins_code(location)}`,
        atomName: Props.atom.auth_atom_id(location),
      },
    ];
  });
  const [first] = texts;
  const empty = { object: '', chain: '', residueName: '', residueNumber: '', atomName: '' };
  const shared = { ...(first ?? { ...empty, copy: '' }) };
  for (const key of Object.keys(shared) as (keyof typeof shared)[]) {
    if (texts.some((text) => text[key] !== shared[key])) shared[key] = '';
  }
  // The same number in another chain is another residue.
  if (!shared.chain) shared.residueName = shared.residueNumber = '';
  if (!shared.residueNumber) shared.residueName = '';
  return { ...shared, atoms: texts.length };
}

function contains(sorted: ArrayLike<number>, wanted: number): boolean {
  let [low, high] = [0, sorted.length - 1];
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] === wanted) return true;
    if (sorted[middle]! < wanted) low = middle + 1;
    else high = middle - 1;
  }
  return false;
}

/** The atoms have other numbers in the object's new model. `matches` are from new to old. */
export function carryGroups(
  measurements: readonly Measurement[],
  object: number,
  matches: Matches | null,
): readonly Measurement[] {
  const affected = (corner: Corner) => corner.some((spot) => spot.object === object);
  if (!measurements.some(({ groups }) => groups.some((group) => group.some(affected)))) {
    return measurements;
  }
  const moved = new Map<number, number>();
  matches?.forEach((old, atom) => {
    if (old >= 0) moved.set(old, atom);
  });
  return measurements.map((one) => ({
    ...one,
    groups: one.groups.flatMap((group) => {
      const next = group.map((corner) =>
        corner.flatMap((spot) => {
          if (spot.object !== object) return [spot];
          const atom = moved.get(spot.atom);
          return atom === undefined ? [] : [{ ...spot, atom }];
        }),
      );
      return next.every((corner) => corner.length > 0) ? [next] : [];
    }),
  }));
}

/** In ångströms or degrees. A dihedral is positive if the far bond is clockwise from the near one. */
export function valueOf(kind: MeasurementKind, points: readonly Vec3[]): number {
  const [a, b, c, d] = points as [Vec3, Vec3, Vec3, Vec3];
  const degrees = 180 / Math.PI;
  switch (kind) {
    case 'distance':
      return Vec3.distance(a, b);
    case 'angle':
      return Vec3.angle(Vec3.sub(Vec3(), a, b), Vec3.sub(Vec3(), c, b)) * degrees;
    case 'dihedral':
      return Vec3.dihedralAngle(a, b, c, d) * degrees;
  }
}

export function draw(
  { kind, dashes, offset }: Pick<Measurement, 'kind' | 'dashes' | 'offset'>,
  groups: readonly (readonly Vec3[])[],
): Drawing {
  const paths: (readonly Vec3[])[] = [];
  const labels: { text: string; at: Vec3 }[] = [];
  for (const points of groups) {
    const value = valueOf(kind, points);
    paths.push(points);
    if (kind === 'distance') {
      labels.push({ text: `${value.toFixed(1)} Å`, at: middle(points[0]!, points[1]!) });
      continue;
    }
    const text = `${value.toFixed(1)}°`;
    if (kind === 'dihedral') {
      labels.push({ text, at: middle(points[1]!, points[2]!) });
      continue;
    }
    const arc = arcOf(points as [Vec3, Vec3, Vec3], value);
    paths.push(arc);
    // Outside of the arc, where the value of one of the arms isn't.
    const top = arc[Math.floor(arc.length / 2)]!;
    labels.push({ text, at: Vec3.lerp(Vec3(), points[1]!, top, 2) });
  }
  // Several values would all move the same way, and that doesn’t help.
  if (offset && labels.length === 1) Vec3.add(labels[0]!.at, labels[0]!.at, offset);
  return { paths, dots: [], labels: dashes.labels ? labels : [] };
}

const middle = (a: Vec3, b: Vec3) => Vec3.scale(Vec3(), Vec3.add(Vec3(), a, b), 0.5);

/** From one arm of an angle to the other, half way along the shorter. */
function arcOf([a, corner, c]: readonly [Vec3, Vec3, Vec3], degrees: number): Vec3[] {
  const [one, other] = [Vec3.sub(Vec3(), a, corner), Vec3.sub(Vec3(), c, corner)];
  const radius = Math.min(Vec3.magnitude(one), Vec3.magnitude(other)) / 2;
  Vec3.normalize(one, one);
  // What is left of the other arm at right angles to the first.
  Vec3.scaleAndSub(other, other, one, Vec3.dot(other, one));
  if (Vec3.magnitude(other) < 1e-6) return [corner, corner];
  Vec3.normalize(other, other);
  const steps = Math.max(2, Math.ceil(degrees / 5));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((degrees * Math.PI) / 180) * (i / steps);
    const at = Vec3.scaleAndAdd(Vec3(), corner, one, radius * Math.cos(angle));
    return Vec3.scaleAndAdd(at, at, other, radius * Math.sin(angle));
  });
}

export function summaryOf(
  { name, kind, enabled, dashes }: Measurement,
  groups: readonly (readonly Vec3[])[],
): MeasurementSummary {
  return { name, kind, enabled, dashes, values: groups.map((points) => valueOf(kind, points)) };
}
