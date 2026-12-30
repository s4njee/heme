import { Mat3, type Mat4, Quat, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { SortedArray } from 'molstar/lib/mol-data/int';
import type { ElementIndex, Model, StructureElement } from 'molstar/lib/mol-model/structure';
import type { BondType } from 'molstar/lib/mol-model/structure/model/types';
import { align } from 'molstar/lib/mol-model/sequence/alignment/alignment';
import { EngineError } from '../../types';
import { Atoms } from './atoms';
import { locationOf, type ResidueAtoms, residuesIn } from './residue-list';
import { isPolymerNucleic, isPolymerProtein, letterOf } from './residues';
import { type Point, superpose } from './superposition';

/** One residue, and where its atoms are by their names. */
interface Site {
  readonly name: string;
  readonly letter: string;
  readonly polymer: 'protein' | 'nucleic' | null;
  readonly atoms: ReadonlyMap<string, { readonly id: ElementIndex; readonly at: Point }>;
  readonly source: ResidueAtoms;
}

/** What has one chain name, in one copy of what the file lists. */
interface Chain {
  readonly polymer: readonly Site[];
  readonly others: readonly Site[];
}

/** Something that only the second structure has, bound to what both have: oxygen on a heme. */
export interface Guest {
  readonly source: ResidueAtoms;
  readonly atoms: readonly { readonly id: ElementIndex; readonly places: readonly Vec3[] }[];
  /** The atom of the first structure that holds it, and which of its own that is bound to. */
  readonly anchor: ElementIndex;
  readonly bound: ElementIndex;
  readonly flag: BondType.Flag;
}

export interface Path {
  /** Where all atoms of the first model are in each state: x, y and z, one after the other. */
  readonly places: readonly Float32Array[];
  /** 1 for the atoms that both structures have a place for. */
  readonly kept: Uint8Array;
  /** 1 for atoms that only the first structure has a place for, bound to what both have. */
  readonly leaving: Uint8Array;
  readonly guests: readonly Guest[];
  /** The atoms of each chain, which turn together. */
  readonly parts: readonly (readonly number[])[];
  readonly chains: number;
  /** Chains of the first structure that the second has no partner for. */
  readonly leftOut: number;
  /** How far the backbone goes, in ångströms: on average (as an RMSD), and at most. */
  readonly rmsd: number;
  readonly farthest: number;
}

/** The share of residues that must be the same for two chains to count as the same protein. */
const ALIKE = 0.6;

/** Atoms closer than this are bound to each other, in ångströms. */
const BOUND = 1.95;
const RELAXATIONS = 40;

/** Names of atoms that only the file tells apart: a ring that has turned over looks the same. */
const TWINS: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  PHE: [
    ['CD1', 'CD2'],
    ['CE1', 'CE2'],
  ],
  TYR: [
    ['CD1', 'CD2'],
    ['CE1', 'CE2'],
  ],
  ASP: [['OD1', 'OD2']],
  GLU: [['OE1', 'OE2']],
  ARG: [['NH1', 'NH2']],
};

function siteOf(source: ResidueAtoms): Site {
  const { structure, unit, atoms, ref } = source;
  const first = locationOf(structure, unit, atoms[0]!);
  const { label_atom_id: names } = unit.model.atomicHierarchy.atoms;
  const places = new Map<string, { id: ElementIndex; at: Point }>();
  const position = Vec3();
  for (const id of atoms) {
    // Of alternate locations, the first.
    if (places.has(names.value(id))) continue;
    unit.conformation.position(id, position);
    places.set(names.value(id), { id, at: [position[0]!, position[1]!, position[2]!] });
  }
  return {
    name: ref.residueName,
    letter: letterOf(ref.residueName),
    polymer: isPolymerProtein(first) ? 'protein' : isPolymerNucleic(first) ? 'nucleic' : null,
    atoms: places,
    source,
  };
}

function chainsIn(atoms: Atoms): Chain[] {
  const chains = new Map<string, { polymer: Site[]; others: Site[] }>();
  for (const residue of residuesIn([{ object: 0, name: '', atoms }])) {
    const key = `${residue.unit.conformation.operator.name}/${residue.ref.chain}`;
    let chain = chains.get(key);
    if (!chain) chains.set(key, (chain = { polymer: [], others: [] }));
    const site = siteOf(residue);
    (site.polymer ? chain.polymer : chain.others).push(site);
  }
  return [...chains.values()].filter(({ polymer }) => polymer.length > 2);
}

export const countChains = (atoms: Atoms): number => chainsIn(atoms).length;

type Sites = readonly (readonly [Site, Site])[];

/** The residues that take the same place in both, or null for chains of different molecules. */
function pairSites(ours: Chain, theirs: Chain): Sites | null {
  const [a, b] = [ours.polymer, theirs.polymer];
  if (a[0]!.polymer !== b[0]!.polymer) return null;
  const { aliA, aliB } = align(
    a.map(({ letter }) => letter),
    b.map(({ letter }) => letter),
    { substMatrix: a[0]!.polymer === 'nucleic' ? 'default' : 'blosum62' },
  );
  const pairs: [Site, Site][] = [];
  let [i, j, same] = [0, 0, 0];
  for (let k = 0; k < aliA.length; k++) {
    const [one, other] = [aliA[k] === '-' ? null : a[i++]!, aliB[k] === '-' ? null : b[j++]!];
    if (!one || !other) continue;
    pairs.push([one, other]);
    if (one.letter === other.letter) same++;
  }
  return same >= ALIKE * Math.min(a.length, b.length) ? pairs : null;
}

/** The atom that stands for a residue. */
const traceOf = ({ atoms }: Site) => (atoms.get('CA') ?? atoms.get("C4'") ?? atoms.get('P'))?.at;

function tracesOf(sites: Sites): [Point, Point][] {
  return sites.flatMap(([one, other]): [Point, Point][] => {
    const [a, b] = [traceOf(one), traceOf(other)];
    return a && b ? [[a, b]] : [];
  });
}

const moved = (point: Point, matrix: Mat4) =>
  Vec3.transformMat4(Vec3(), Vec3.create(...point), matrix);

function middleOf(points: readonly ArrayLike<number>[]): Vec3 {
  const middle = Vec3();
  for (const [x, y, z] of points as readonly Point[])
    Vec3.add(middle, middle, Vec3.create(x, y, z));
  return Vec3.scale(middle, middle, 1 / points.length);
}

interface Pairing {
  readonly ours: Chain;
  readonly theirs: Chain;
  readonly sites: Sites;
}

/**
 * Which chain goes where. The four of haemoglobin are two and two alike, so try each way to lay
 * one on another, let the rest follow, and take the way in which all of them move least.
 */
function pairChains(ours: readonly Chain[], theirs: readonly Chain[]): Pairing[] {
  const sites = ours.map((one) => theirs.map((other) => pairSites(one, other)));
  let best: { pairs: Pairing[]; rmsd: number } | null = null;
  for (const [i, row] of sites.entries()) {
    for (const [j, seed] of row.entries()) {
      if (!seed || tracesOf(seed).length < 3) continue;
      const { bTransform } = superpose(tracesOf(seed).map(([a, b]) => [b, a]));
      const near = sites.flatMap((all, a) =>
        all.flatMap((pairs, b) => {
          const traces = pairs ? tracesOf(pairs) : [];
          if (!pairs || traces.length < 3) return [];
          const there = middleOf(traces.map(([, point]) => moved(point, bTransform)));
          const distance = Vec3.distance(middleOf(traces.map(([point]) => point)), there);
          return [{ a, b, pairs, distance: a === i && b === j ? -1 : distance }];
        }),
      );
      near.sort((a, b) => a.distance - b.distance);
      const [usedA, usedB] = [new Set<number>(), new Set<number>()];
      const found: (Pairing & { at: number })[] = [];
      for (const { a, b, pairs } of near) {
        if (usedA.has(a) || usedB.has(b)) continue;
        usedA.add(a);
        usedB.add(b);
        found.push({ at: a, ours: ours[a]!, theirs: theirs[b]!, sites: pairs });
      }
      found.sort((a, b) => a.at - b.at);
      const { rmsd } = superpose(found.flatMap((one) => tracesOf(one.sites)));
      const better = !best || found.length > best.pairs.length;
      if (better || (found.length === best!.pairs.length && rmsd < best!.rmsd - 1e-6)) {
        best = { pairs: found, rmsd };
      }
    }
  }
  if (best) return best.pairs;
  throw new EngineError(
    'cannot-align',
    'The two have no chain in common. A movement needs the same molecule twice, in two shapes.',
  );
}

/** An atom on its way, in the frame of its chain. */
interface Traveller {
  readonly id: ElementIndex;
  readonly start: Vec3;
  /** Null if the other structure doesn't say where it ends up. */
  end: Vec3 | null;
}

/**
 * How the atoms get from one structure to the other in `count` states, the first and last of which
 * are the structures themselves. Each chain turns as a whole while it changes its shape, and bonds
 * keep their lengths. It's a smooth way there, not one that anybody has seen.
 */
export function pathBetween(model: Model, first: Atoms, second: Atoms, count: number): Path {
  const [ours, theirs] = [chainsIn(first), chainsIn(second)];
  const pairs = pairChains(ours, theirs);
  const all = pairs.flatMap(({ sites }) => tracesOf(sites));
  // Laid on the first as well as a whole can be, so that nothing drifts away.
  const { bTransform: fit, rmsd } = superpose(all.map(([a, b]) => [b, a]));
  const total = model.atomicHierarchy.atoms._rowCount;
  const { x, y, z } = model.atomicConformation;
  const kept = new Uint8Array(total);
  const places = Array.from({ length: count }, () => {
    const out = new Float32Array(3 * total);
    for (let i = 0; i < total; i++) out.set([x[i]!, y[i]!, z[i]!], 3 * i);
    return out;
  });
  const leaving = new Uint8Array(total);
  const guests: Guest[] = [];
  const parts: number[][] = [];
  for (const pair of pairs) {
    const { travellers, left, arriving } = travel(pair, fit, places);
    guests.push(...arriving);
    for (const id of left) leaving[id] = 1;
    for (const residue of travellers) for (const { id } of residue) kept[id] = 1;
    parts.push(travellers.flatMap((residue) => residue.map(({ id }) => id)));
    relax(travellers, places);
  }
  const farthest = Math.max(
    ...all.map(([a, b]) => Vec3.distance(Vec3.create(...a), moved(b, fit))),
  );
  return {
    places,
    kept,
    leaving,
    guests,
    parts,
    chains: pairs.length,
    leftOut: ours.length - pairs.length,
    rmsd,
    farthest,
  };
}

/** Ligands of the same kind that end up nearest to each other. */
function pairOthers(ours: Chain, theirs: Chain, back: Mat4): [Site, Site][] {
  const middle = ({ atoms }: Site, matrix?: Mat4) =>
    middleOf(Array.from(atoms.values(), ({ at }) => (matrix ? moved(at, matrix) : at)));
  const free = new Set(theirs.others);
  return ours.others.flatMap((one): [Site, Site][] => {
    const near = [...free]
      .filter(({ name }) => name === one.name)
      .map((site) => ({ site, distance: Vec3.distance(middle(one), middle(site, back)) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (!near || near.distance > 8) return [];
    free.delete(near.site);
    return [[one, near.site]];
  });
}

interface Bound {
  readonly site: Site;
  readonly own: ElementIndex;
  /** What holds it, in the same structure and in the other. */
  readonly holder: Site;
  readonly partner: Site;
  readonly name: string;
  readonly flag: BondType.Flag;
}

/** Those of `sites` that are bound to something which has a partner in the other structure. */
function boundIn(sites: readonly Site[], partners: ReadonlyMap<Site, Site>): Bound[] {
  const held = new Map<string, { holder: Site; partner: Site; name: string; at: Point }>();
  for (const [holder, partner] of partners) {
    for (const [name, { id, at }] of holder.atoms) {
      if (!partner.atoms.has(name)) continue;
      held.set(`${holder.source.unit.id}/${id}`, { holder, partner, name, at });
    }
  }
  return sites.flatMap((site) => {
    const { structure, unit } = site.source;
    const { interUnitBonds: bonds } = structure;
    let nearest: (Bound & { distance: number }) | null = null;
    for (const { id, at } of site.atoms.values()) {
      const index = SortedArray.indexOf(unit.elements, id) as StructureElement.UnitIndex;
      for (const edge of bonds.getEdgeIndices(index, unit.id)) {
        const { unitB, indexB, props } = bonds.edges[edge]!;
        const other = structure.unitMap.get(unitB)!.elements[indexB]!;
        const found = held.get(`${unitB}/${other}`);
        if (!found) continue;
        const distance = Vec3.distance(Vec3.create(...at), Vec3.create(...found.at));
        if (nearest && nearest.distance <= distance) continue;
        nearest = { ...found, site, own: id, flag: props.flag, distance };
      }
    }
    return nearest ? [nearest] : [];
  });
}

function travel(
  { ours, theirs, sites }: Pairing,
  fit: Mat4,
  places: readonly Float32Array[],
): { travellers: Traveller[][]; left: ElementIndex[]; arriving: Guest[] } {
  const traces = tracesOf(sites).map(([a, b]) => [a, moved(b, fit) as unknown as Point] as const);
  const { bTransform: there } = superpose(traces);
  // From where the second structure has the chain back to where the first has it.
  const { bTransform: home } = superpose(tracesOf(sites).map(([a, b]) => [b, a] as const));
  const [from, to] = [0, 1].map((side) => middleOf(traces.map((pair) => pair[side]!))) as [
    Vec3,
    Vec3,
  ];
  const turn = Quat.normalize(Quat(), Quat.fromMat3(Quat(), Mat3.fromMat4(Mat3(), there)));
  // The short way round.
  if (turn[3]! < 0) for (let k = 0; k < 4; k++) turn[k] = -turn[k]!;

  const partners = new Map([...sites, ...pairOthers(ours, theirs, home)]);
  const residues = [...ours.polymer, ...ours.others.filter((site) => partners.has(site))].map(
    (site): Traveller[] => {
      const partner = partners.get(site);
      const ends = new Map<string, Vec3>();
      const same = partner?.name === site.name;
      for (const [name, { at }] of partner?.atoms ?? []) {
        if (same || BACKBONE.has(name)) ends.set(name, moved(at, home));
      }
      if (same) untwist(site, ends);
      return Array.from(site.atoms, ([name, { id, at }]) => ({
        id,
        start: Vec3.create(...at),
        end: ends.get(name) ?? null,
      }));
    },
  );
  fillIn(residues);

  const alone = ours.others.filter((site) => !partners.has(site));
  const leaving = boundIn(alone, partners).map((bound) => {
    const take = along(bound, null, home);
    return Array.from(bound.site.atoms.values(), ({ id, at }): Traveller => {
      const start = Vec3.create(...at);
      return { id, start, end: take(start) };
    });
  });
  residues.push(...leaving);

  const [turned, middle] = [Quat(), Vec3()];
  const placed = (start: Vec3, end: Vec3, share: number): Vec3 => {
    Quat.slerp(turned, Quat.identity(), turn, share);
    Vec3.lerp(middle, from, to, share);
    const place = Vec3.sub(Vec3(), Vec3.lerp(Vec3(), start, end, share), from);
    return Vec3.add(place, Vec3.transformQuat(place, place, turned), middle);
  };
  const shareOf = (state: number) => state / (places.length - 1);
  places.forEach((out, state) => {
    for (const { id, start, end } of residues.flat()) {
      out.set(placed(start, end!, shareOf(state)), 3 * id);
    }
  });

  const known = new Set(partners.values());
  const back = new Map(Array.from(partners, ([one, other]) => [other, one] as const));
  const arriving = boundIn(
    theirs.others.filter((site) => !known.has(site)),
    back,
  ).map((bound): Guest => {
    const take = along(bound, home, null);
    const atoms = Array.from(bound.site.atoms.values(), ({ id, at }) => {
      const end = moved(at, home);
      const start = take(end);
      return { id, places: places.map((_, state) => placed(start, end, shareOf(state))) };
    });
    const anchor = bound.partner.atoms.get(bound.name)!.id;
    return { source: bound.site.source, atoms, anchor, bound: bound.own, flag: bound.flag };
  });
  return { travellers: residues, left: leaving.flat().map(({ id }) => id), arriving };
}

/** Takes what is bound to `holder` to where `partner` would hold it, as far from the same atom. */
function along(
  { holder, partner, name }: Bound,
  /** Where to put each of the two structures first. */
  own: Mat4 | null,
  other: Mat4 | null,
): (at: Vec3) => Vec3 {
  const put = ({ at }: { at: Point }, matrix: Mat4 | null) =>
    matrix ? moved(at, matrix) : Vec3.create(...at);
  const pairs = Array.from(holder.atoms).flatMap(([name, atom]): [Point, Point][] => {
    const same = partner.atoms.get(name);
    return same ? [[put(atom, own) as unknown as Point, put(same, other) as unknown as Point]] : [];
  });
  const turn = Quat.identity();
  if (pairs.length > 2) {
    Quat.fromMat3(turn, Mat3.fromMat4(Mat3(), superpose(pairs).bTransform));
    Quat.normalize(turn, turn);
  }
  const [from, to] = [put(holder.atoms.get(name)!, own), put(partner.atoms.get(name)!, other)];
  return (at) => {
    const offset = Vec3.sub(Vec3(), at, from);
    return Vec3.add(offset, Vec3.transformQuat(offset, offset, turn), to);
  };
}

const BACKBONE: ReadonlySet<string> = new Set([
  ...['N', 'CA', 'C', 'O', 'CB', 'P', 'OP1', 'OP2'],
  ...["O5'", "C5'", "C4'", "O4'", "C3'", "O3'", "C2'", "O2'", "C1'"],
]);

/** Give atoms that look the same the names with which they move least. */
function untwist({ name, atoms }: Site, ends: Map<string, Vec3>): void {
  const twins = TWINS[name];
  if (!twins) return;
  const way = (a: string, b: string) => {
    const [from, to] = [atoms.get(a)?.at, ends.get(b)];
    return from && to ? Vec3.squaredDistance(Vec3.create(...from), to) : 0;
  };
  let gain = 0;
  for (const [a, b] of twins) gain += way(a, a) + way(b, b) - way(a, b) - way(b, a);
  if (gain <= 0) return;
  for (const [a, b] of twins) {
    const [one, other] = [ends.get(a), ends.get(b)];
    if (!one || !other) continue;
    ends.set(a, other);
    ends.set(b, one);
  }
}

/** Atoms that only one structure has go along with those next to them. */
function fillIn(residues: readonly Traveller[][]): void {
  const shifts = residues.map((atoms) => {
    const known = atoms.filter(({ end }) => end);
    if (known.length === 0) return null;
    return middleOf(known.map(({ start, end }) => Vec3.sub(Vec3(), end!, start)));
  });
  residues.forEach((atoms, i) => {
    if (atoms.every(({ end }) => end)) return;
    let shift: Vec3 | null = null;
    for (let k = 0; k < residues.length && !shift; k++) {
      shift = shifts[i - k] ?? shifts[i + k] ?? null;
    }
    for (const atom of atoms) atom.end ??= Vec3.add(Vec3(), atom.start, shift ?? Vec3());
  });
}

/** A side chain that turns over would shrink on a straight way. Pull bonds back to their lengths. */
function relax(residues: readonly Traveller[][], places: readonly Float32Array[]): void {
  const last = places.length - 1;
  const between = (out: Float32Array, a: number, b: number) =>
    Math.hypot(
      out[3 * a]! - out[3 * b]!,
      out[3 * a + 1]! - out[3 * b + 1]!,
      out[3 * a + 2]! - out[3 * b + 2]!,
    );
  const bound = new Map<number, number[]>();
  const pairs: { a: number; b: number; from: number; to: number }[] = [];
  const keep = (a: number, b: number) =>
    pairs.push({ a, b, from: between(places[0]!, a, b), to: between(places[last]!, a, b) });
  residues.forEach((atoms, i) => {
    const near = [...atoms, ...(residues[i - 1] ?? [])];
    atoms.forEach(({ id }, k) => {
      for (const { id: other } of near.slice(k + 1)) {
        if (between(places[0]!, id, other) > BOUND) continue;
        keep(id, other);
        bound.set(id, [...(bound.get(id) ?? []), other]);
        bound.set(other, [...(bound.get(other) ?? []), id]);
      }
    });
  });
  // The angles, too: two atoms that are bound to the same one stay as far apart as they were.
  for (const ends of bound.values()) {
    ends.forEach((a, i) => ends.slice(i + 1).forEach((b) => keep(a, b)));
  }
  for (let state = 1; state < last; state++) {
    const out = places[state]!;
    const share = state / last;
    for (let round = 0; round < RELAXATIONS; round++) {
      for (const { a, b, from, to } of pairs) {
        const now = between(out, a, b);
        if (now < 1e-3) continue;
        const pull = (0.5 * (now - (from + (to - from) * share))) / now;
        for (let k = 0; k < 3; k++) {
          const by = pull * (out[3 * a + k]! - out[3 * b + k]!);
          out[3 * a + k]! -= by;
          out[3 * b + k]! += by;
        }
      }
    }
  }
}

/** The share of the way at which guests start to appear, and at which they are all there. */
const [COMING, THERE] = [0.1, 0.6];

/** How much of a guest there is at a share of the way, from 0 to 1. */
export function presenceAt(share: number): number {
  const at = Math.max(0, Math.min(1, (share - COMING) / (THERE - COMING)));
  return at * at * (3 - 2 * at);
}
