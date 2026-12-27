import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import {
  type Structure,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type {
  ContactKind,
  Interaction,
  InteractionEnd,
  InteractionKind,
  InteractionSummary,
  Rgb,
} from '../../types';
import { Atoms } from './atoms';
import { backboneBonds, peptidesIn } from './backbone';
import type { Matches } from './carry-over';
import { carryFlags, type Flags, flaggedIn, flagsOf } from './flags';
import { contactsBetween, type Found } from './interactions';
import { type Corner, type locateIn, type Place, positionOf } from './measurements';
import { locationOf, refOf } from './residue-list';

/** Some atoms of the scene, by the numbers of their objects. They move along to other states. */
export type Side = ReadonlyMap<number, Flags>;

export interface InteractionSet {
  readonly name: string;
  readonly enabled: boolean;
  /** Those that were looked for. */
  readonly kinds: readonly InteractionKind[];
  readonly hidden: ReadonlySet<InteractionKind>;
  /** Between two sides, or within the backbone of one. */
  readonly sides: readonly [Side] | readonly [Side, Side];
  readonly found: readonly Found[];
}

type Structures = ReadonlyMap<number, Structure>;
type Locate = ReturnType<typeof locateIn>;

export function sideOf(places: readonly Place[]): Side {
  return new Map(places.map(({ object, atoms }) => [object, flagsOf(atoms)]));
}

export function placesIn(side: Side, structures: Structures): Place[] {
  return [...side].flatMap(([object, flags]) => {
    const structure = structures.get(object);
    if (!structure) return [];
    const atoms = flaggedIn(structure, flags);
    return Atoms.isEmpty(atoms) ? [] : [{ object, atoms }];
  });
}

/** What is there between the sides now. The models went through `prepareContacts`. */
export function findIn(
  { sides, kinds }: Pick<InteractionSet, 'sides' | 'kinds'>,
  structures: Structures,
): Found[] {
  const [one, other] = sides.map((side) => placesIn(side, structures));
  if (!other) return backboneBonds(peptidesIn(one!));
  return contactsBetween(one!, other, kinds as readonly ContactKind[]);
}

export const isAbout = ({ sides }: Pick<InteractionSet, 'sides'>, object: number) =>
  sides.some((side) => side.has(object));

/** An object shows another structure. See `carryFlags`. Without `matches`, it is gone. */
export function carrySide(
  side: Side,
  object: number,
  matches: Matches | null,
  to: Structure | null,
  sameCopies: boolean,
): Side {
  const flags = side.get(object);
  if (!flags) return side;
  const next = new Map(side);
  if (matches && to) next.set(object, carryFlags(flags, matches, to, sameCopies));
  else next.delete(object);
  return next;
}

export function summaryOf(
  { name, enabled, kinds, hidden, found }: InteractionSet,
  colorOf: (kind: InteractionKind) => Rgb,
): InteractionSummary {
  const counts = new Map<InteractionKind, number>();
  for (const { kind } of found) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return {
    name,
    enabled,
    kinds: kinds.map((kind) => ({
      kind,
      count: counts.get(kind) ?? 0,
      shown: !hidden.has(kind),
      color: colorOf(kind),
    })),
  };
}

/** The lines to draw for each kind that is shown. */
export function pathsOf(
  { found, hidden }: InteractionSet,
  locate: Locate,
): Map<InteractionKind, Vec3[][]> {
  const paths = new Map<InteractionKind, Vec3[][]>();
  for (const { kind, ends } of found) {
    if (hidden.has(kind)) continue;
    const points = ends.map((corner) => positionOf(corner, locate, false));
    if (!points.every((point) => point !== null)) continue;
    const list = paths.get(kind);
    if (list) list.push(points);
    else paths.set(kind, [points]);
  }
  return paths;
}

export function listOf(
  { name, found }: Pick<InteractionSet, 'name' | 'found'>,
  locate: Locate,
  objects: ReadonlyMap<number, { readonly name: string; readonly structure: Structure }>,
): Interaction[] {
  return found.flatMap(({ kind, ends }) => {
    const points = ends.map((corner) => positionOf(corner, locate, false));
    const [from, to] = ends.map((corner) => describeEnd(corner, locate, objects));
    if (!from || !to || !points[0] || !points[1]) return [];
    return [{ name, kind, from, to, distance: Vec3.distance(points[0], points[1]) }];
  });
}

function describeEnd(
  corner: Corner,
  locate: Locate,
  objects: ReadonlyMap<number, { readonly name: string; readonly structure: Structure }>,
): InteractionEnd | null {
  const [first] = corner;
  const object = first && objects.get(first.object);
  if (!object) return null;
  const { name, structure } = object;
  const atomNames: string[] = [];
  let ref: InteractionEnd | null = null;
  for (const spot of corner) {
    const found = locate(spot);
    if (!found || !Unit.isAtomic(found.unit)) continue;
    const { unit, element } = found;
    atomNames.push(Props.atom.auth_atom_id(locationOf(structure, unit, element)));
    ref ??= { ...refOf(name, structure, unit, element), atomNames };
  }
  return ref;
}
