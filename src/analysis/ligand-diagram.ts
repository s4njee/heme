import type { LigandDiagram } from '../engine/types';

type Point = readonly [x: number, y: number];
type Line = readonly [from: Point, to: Point];

/** Half the size of a residue's label, where a bond is 1 long. */
export const LABEL = { x: 1.25, y: 0.44 };
/** From the ligand's end of a line to the residue. */
const REACHES = [2, 2.5, 3, 3.6, 4.3, 5.1, 6];
const TURNS = 36;
/** How often each residue may move again once the others have their places. */
const ROUNDS = 4;

export interface Placed {
  readonly residues: readonly {
    /** Its place in the diagram's `residues`. */
    readonly residue: number;
    readonly at: Point;
  }[];
  readonly links: readonly {
    /** Its place in the diagram's `links`. */
    readonly link: number;
    /** Where the line begins: an atom, or the middle of several. */
    readonly from: Point;
    /** Where it meets the label. */
    readonly to: Point;
    readonly residue: number;
  }[];
  /** Around everything. */
  readonly box: { readonly min: Point; readonly max: Point };
}

interface Node {
  readonly residue: number;
  readonly ends: readonly Point[];
  /** How much of its lines has to be seen: there is a number on some. */
  readonly least: number;
  readonly spots: readonly Point[];
  at: Point | null;
}

/**
 * Put the residues that interact around a flat ligand, near what they interact with, so that they
 * cover neither it nor each other and few lines cross.
 */
export function placeResidues({ atoms, bonds, links }: LigandDiagram): Placed {
  const points = atoms.map(({ at }) => at);
  const sticks = bonds.map(({ a, b }): Line => [points[a]!, points[b]!]);
  const ends = links.map(({ atoms: own, residue }, link) => ({
    link,
    residue,
    from: middle(own.map((atom) => points[atom]!)),
  }));
  const nodes = [...new Set(ends.map(({ residue }) => residue))].map((residue): Node => {
    const own = ends.filter((end) => end.residue === residue).map(({ from }) => from);
    const plain = links.every((one) => one.residue !== residue || one.kind === 'hydrophobic');
    return {
      residue,
      ends: own,
      least: plain ? 0.7 : 1.6,
      spots: around(middle(own), points),
      at: null,
    };
  });
  // Those with the least room go first.
  nodes.sort((a, b) => a.spots.length - b.spots.length || a.residue - b.residue);
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false;
    for (const node of nodes) {
      const others = nodes.filter((one) => one !== node && one.at !== null);
      let [best, least] = [
        node.at,
        node.at ? costOf(node, node.at, others, sticks) - 1e-6 : Infinity,
      ];
      for (const spot of node.spots) {
        const cost = costOf(node, spot, others, sticks);
        if (cost < least) [best, least] = [spot, cost];
      }
      moved ||= best !== node.at;
      node.at = best;
    }
    if (!moved) break;
  }

  const corners = [
    ...points.map((at) => ({ at, x: 0.5, y: 0.5 })),
    ...nodes.map(({ at }) => ({ at: at!, ...LABEL })),
  ];
  const side = (sign: 1 | -1, axis: 0 | 1) =>
    sign * Math.max(...corners.map((one) => sign * one.at[axis] + (axis === 0 ? one.x : one.y)));
  return {
    residues: nodes.map(({ residue, at }) => ({ residue, at: at! })),
    links: ends.map((end) => ({
      ...end,
      to: edge(end.from, nodes.find(({ residue }) => residue === end.residue)!.at!),
    })),
    box: { min: [side(-1, 0), side(-1, 1)], max: [side(1, 0), side(1, 1)] },
  };
}

/** Places for a label near `from` that don't cover any atom. */
function around(from: Point, atoms: readonly Point[]): Point[] {
  const spots = (reaches: readonly number[]) =>
    reaches.flatMap((reach) =>
      Array.from({ length: TURNS }, (_, i): Point => {
        const turn = (2 * Math.PI * i) / TURNS;
        return [from[0] + reach * Math.cos(turn), from[1] + reach * Math.sin(turn)];
      }).filter((spot) => atoms.every((atom) => !covers(spot, atom, 0.45, 0.4))),
    );
  const near = spots(REACHES);
  // Only from deep inside something large.
  return near.length > 0 ? near : spots([8, 11, 15, 20, 30, 50]);
}

function costOf(node: Node, at: Point, others: readonly Node[], sticks: readonly Line[]): number {
  let cost = 0;
  const lines = node.ends.map((from): Line => [from, at]);
  for (const line of lines) {
    cost += length(line);
    const seen = length([line[0], edge(...line)]);
    if (seen < node.least) cost += 10 * (node.least - seen);
    for (const stick of sticks) if (cross(line, stick)) cost += 1.2;
  }
  for (const { at: there, ends } of others) {
    if (covers(at, there!, LABEL.x + 0.12, LABEL.y + 0.12)) cost += 60;
    for (const from of ends) {
      const other: Line = [from, there!];
      if (passes(other, at)) cost += 8;
      for (const line of lines) if (cross(line, other)) cost += 4;
    }
    for (const line of lines) if (passes(line, there!)) cost += 8;
  }
  return cost;
}

/** Whether a label at `at` reaches into a box around `point`. */
const covers = (at: Point, point: Point, x: number, y: number) =>
  Math.abs(at[0] - point[0]) < LABEL.x + x && Math.abs(at[1] - point[1]) < LABEL.y + y;

/** Where a line to the middle of a label meets its edge. */
function edge(from: Point, label: Point): Point {
  const [x, y] = [from[0] - label[0], from[1] - label[1]];
  const part = Math.min(1, LABEL.x / Math.abs(x || 1e-9), LABEL.y / Math.abs(y || 1e-9));
  return [label[0] + x * part, label[1] + y * part];
}

const length = ([from, to]: Line) => Math.hypot(to[0] - from[0], to[1] - from[1]);

/** Whether a line goes through a label. */
function passes([from, to]: Line, label: Point): boolean {
  const steps = Math.ceil(length([from, to]) / 0.4);
  for (let i = 0; i <= steps; i++) {
    const part = i / steps;
    const at = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part] as const;
    if (Math.abs(at[0] - label[0]) < LABEL.x && Math.abs(at[1] - label[1]) < LABEL.y) return true;
  }
  return false;
}

/** Whether two lines cross. Ones that begin at the same place don't. */
function cross([a, b]: Line, [c, d]: Line): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const tiny = 1e-6;
  return side(a, b, c) * side(a, b, d) < -tiny && side(c, d, a) * side(c, d, b) < -tiny;
}

function middle(points: readonly Point[]): Point {
  const sum = points.reduce<Point>(([x, y], [dx, dy]) => [x + dx, y + dy], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}
