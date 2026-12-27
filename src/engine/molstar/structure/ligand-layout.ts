/** Where an atom is on paper. */
export type Point = readonly [x: number, y: number];

type Spot = [x: number, y: number];

interface Molecule {
  /** Where each atom is in space. */
  readonly atoms: readonly ArrayLike<number>[];
  readonly bonds: readonly (readonly [number, number])[];
}

/** Between atoms that aren't bonded, in bond lengths. Anything closer looks like a mistake. */
const APART = 0.9;
const DEGREE = Math.PI / 180;

/**
 * Lay a molecule out flat, as chemists draw it, with bonds that are 1 long. Rings keep the shape
 * that they have from their best side, evened out. What hangs from them zigzags away, and folds
 * the other way wherever that keeps parts from lying on each other.
 */
export function layOut({ atoms, bonds }: Molecule): Point[] {
  const next = neighboursOf(atoms.length, bonds);
  const rings = smallRings(atoms.length, bonds);
  const systems = ringSystems(atoms.length, next);
  const at: (Spot | null)[] = atoms.map(() => null);
  const shapes = systems.members.map((members) => flatten(members, atoms, bonds, rings));

  let edge = 0;
  for (const start of startsOf(atoms.length, next, systems.members)) {
    if (at[start]) continue;
    const before = at.map((spot) => spot !== null);
    place(start, [0, 0], null);
    untangle(at, next, bonds, systems.of);
    // Parts that aren't bonded to each other go side by side.
    const own = at.flatMap((spot, i) => (spot && !before[i] ? [spot] : []));
    const left = Math.min(...own.map(([x]) => x));
    for (const spot of own) spot[0] += edge - left;
    edge = Math.max(...own.map(([x]) => x)) + 2;
  }
  return centered(at as Spot[]);

  /** Put `atom` at `spot`, and then all that is bonded to it. `from` is where it was reached. */
  function place(atom: number, spot: Spot, from: number | null): void {
    const system = systems.of[atom]!;
    if (system < 0) {
      at[atom] = spot;
      spread(atom, from);
      return;
    }
    const shape = shapes[system]!;
    const members = systems.members[system]!;
    const own = shape.get(atom)!;
    // Its way out has to point to where it is held.
    let turn = 0;
    if (from !== null) {
      const out = wayOut(atom, shape);
      const [x, y] = at[from]!;
      turn = Math.atan2(y - spot[1], x - spot[0]) - out;
    }
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    for (const member of members) {
      const [x, y] = shape.get(member)!;
      const [dx, dy] = [x - own[0], y - own[1]];
      at[member] = [spot[0] + dx * cos - dy * sin, spot[1] + dx * sin + dy * cos];
    }
    for (const member of members) spread(member, member === atom ? from : null);
  }

  /** The direction, inside its ring system, that leads out of it from one of its atoms. */
  function wayOut(atom: number, shape: ReadonlyMap<number, Point>): number {
    const [x, y] = shape.get(atom)!;
    let [dx, dy] = [0, 0];
    for (const other of next[atom]!) {
      const spot = shape.get(other);
      if (!spot) continue;
      dx += x - spot[0];
      dy += y - spot[1];
    }
    if (Math.hypot(dx, dy) > 0.2) return Math.atan2(dy, dx);
    const all = [...shape.values()];
    const middle = all.reduce(([a, b], [c, d]) => [a + c / all.length, b + d / all.length], [0, 0]);
    return Math.atan2(y - middle[1]!, x - middle[0]!);
  }

  /** Place what is bonded to an atom and has no place yet. */
  function spread(atom: number, from: number | null): void {
    const [x, y] = at[atom]!;
    const waiting = next[atom]!.filter((other) => !at[other]);
    if (waiting.length === 0) return;
    // The longest branch goes on, and the short ones go to its sides.
    const sizes = new Map(waiting.map((other) => [other, branchSize(other, atom)]));
    waiting.sort((a, b) => sizes.get(b)! - sizes.get(a)!);
    const placed = next[atom]!.filter((other) => at[other]);
    const angles = directions(atom, from, placed, waiting.length);
    waiting.forEach((other, i) => {
      if (at[other]) return;
      const angle = angles[i]!;
      place(other, [x + Math.cos(angle), y + Math.sin(angle)], atom);
    });
  }

  function directions(
    atom: number,
    from: number | null,
    placed: readonly number[],
    count: number,
  ): number[] {
    const [x, y] = at[atom]!;
    const towards = (other: number) => Math.atan2(at[other]![1] - y, at[other]![0] - x);
    if (placed.length === 0) {
      return Array.from({ length: count }, (_, i) => (i * 2 * Math.PI) / Math.max(count, 3));
    }
    const system = systems.of[atom]!;
    if (system >= 0) {
      const out = wayOut(atom, new Map(systems.members[system]!.map((one) => [one, at[one]!])));
      // What it was reached from is straight ahead then.
      if (from !== null) return [60, -60, 90].map((angle) => out + angle * DEGREE);
      return Array.from({ length: count }, (_, i) => out + (i - (count - 1) / 2) * 60 * DEGREE);
    }
    const back = towards(placed[0]!);
    const total = placed.length + count;
    if (total === 2)
      return [back + (isStraight(atom) ? Math.PI : side(atom, placed[0]!) * 120 * DEGREE)];
    if (total === 3) {
      const way = side(atom, placed[0]!);
      return [back + way * 120 * DEGREE, back - way * 120 * DEGREE];
    }
    // As a phosphate: straight on, and the others at right angles.
    const turn = (2 * Math.PI) / total;
    const middle = Math.floor(total / 2);
    const order = Array.from({ length: total - 1 }, (_, i) => i + 1).sort(
      (a, b) => Math.abs(a - middle) - Math.abs(b - middle),
    );
    return order.map((step) => back + step * turn);
  }

  /** Which way to go for a zigzag: not to where the atom before the last one is. */
  function side(atom: number, last: number): 1 | -1 {
    const [x, y] = at[atom]!;
    const [lx, ly] = at[last]!;
    const before = next[last]!.find((other) => other !== atom && at[other]);
    if (before === undefined) return 1;
    const [bx, by] = at[before]!;
    return (lx - x) * (by - ly) - (ly - y) * (bx - lx) > 0 ? -1 : 1;
  }

  /** Two double bonds or a triple one leave no bend. */
  function isStraight(atom: number): boolean {
    const [a, b] = next[atom]!;
    if (a === undefined || b === undefined) return false;
    const [p, q, r] = [atoms[a]!, atoms[atom]!, atoms[b]!];
    const [u, v] = [p, r].map((end) => [0, 1, 2].map((k) => end[k]! - q[k]!)) as [
      number[],
      number[],
    ];
    const dot = u.reduce((sum, value, k) => sum + value * v[k]!, 0);
    return dot / (Math.hypot(...u) * Math.hypot(...v)) < -0.95;
  }

  function branchSize(start: number, without: number): number {
    const seen = new Set([start, without]);
    const queue = [start];
    for (const atom of queue) {
      for (const other of next[atom]!) {
        if (seen.has(other)) continue;
        seen.add(other);
        queue.push(other);
      }
    }
    return queue.length;
  }
}

function neighboursOf(count: number, bonds: Molecule['bonds']): number[][] {
  const next = Array.from({ length: count }, (): number[] => []);
  for (const [a, b] of bonds) {
    next[a]!.push(b);
    next[b]!.push(a);
  }
  return next;
}

/** Larger ones keep the shape that they have in space. */
const LARGEST_RING = 8;

/** The smallest ring through each bond, with its atoms in order. */
export function smallRings(count: number, bonds: Molecule['bonds']): number[][] {
  const next = neighboursOf(count, bonds);
  const rings = new Map<string, number[]>();
  for (const [a, b] of bonds) {
    const from = new Map([[a, -1]]);
    const queue = [a];
    for (const atom of queue) {
      if (from.has(b)) break;
      for (const other of next[atom]!) {
        if (from.has(other) || (atom === a && other === b)) continue;
        from.set(other, atom);
        queue.push(other);
      }
    }
    if (!from.has(b)) continue;
    const ring: number[] = [];
    for (let atom = b; atom >= 0; atom = from.get(atom)!) ring.push(atom);
    if (ring.length <= LARGEST_RING) rings.set(ring.toSorted((x, y) => x - y).join(), ring);
  }
  return [...rings.values()];
}

/** Atoms that rings hold together: those left when all bonds are cut that no ring goes through. */
function ringSystems(count: number, next: readonly (readonly number[])[]) {
  const order = new Int32Array(count).fill(-1);
  const low = new Int32Array(count);
  const bridges = new Set<string>();
  let time = 0;
  const visit = (atom: number, from: number) => {
    order[atom] = low[atom] = time++;
    for (const other of next[atom]!) {
      if (other === from) continue;
      if (order[other]! >= 0) low[atom] = Math.min(low[atom]!, order[other]!);
      else {
        visit(other, atom);
        low[atom] = Math.min(low[atom]!, low[other]!);
        if (low[other]! > order[atom]!) bridges.add(`${atom}/${other}`).add(`${other}/${atom}`);
      }
    }
  };
  for (let atom = 0; atom < count; atom++) if (order[atom]! < 0) visit(atom, -1);

  const of = new Int32Array(count).fill(-1);
  const members: number[][] = [];
  for (let atom = 0; atom < count; atom++) {
    if (of[atom]! >= 0) continue;
    const inRing = (a: number) => next[a]!.filter((b) => !bridges.has(`${a}/${b}`));
    if (inRing(atom).length === 0) continue;
    const system = [atom];
    of[atom] = members.length;
    for (const one of system) {
      for (const other of inRing(one)) {
        if (of[other]! >= 0) continue;
        of[other] = members.length;
        system.push(other);
      }
    }
    members.push(system);
  }
  return { of, members };
}

/** One atom of each part to begin with, in the largest ring system if there is one. */
function startsOf(
  count: number,
  next: readonly (readonly number[])[],
  systems: readonly (readonly number[])[],
): number[] {
  const largest = systems.toSorted((a, b) => b.length - a.length).map(([first]) => first!);
  // Otherwise at an end, so that the longest chain is one zigzag.
  const farthest = (start: number) => {
    const queue = [start];
    const seen = new Set(queue);
    for (const atom of queue) {
      for (const other of next[atom]!) {
        if (seen.has(other)) continue;
        seen.add(other);
        queue.push(other);
      }
    }
    return queue.at(-1)!;
  };
  return [...largest, ...Array.from({ length: count }, (_, atom) => farthest(atom))];
}

/** A ring system seen from its flattest side, with even bonds and polygons. */
function flatten(
  members: readonly number[],
  atoms: Molecule['atoms'],
  bonds: Molecule['bonds'],
  rings: readonly (readonly number[])[],
): Map<number, Point> {
  const inside = new Set(members);
  const wanted = new Map<string, { a: number; b: number; length: number }>();
  const want = (a: number, b: number, length: number) => {
    const key = a < b ? `${a}/${b}` : `${b}/${a}`;
    if (!wanted.has(key)) wanted.set(key, { a, b, length });
  };
  const next = new Map<number, number[]>(members.map((atom) => [atom, []]));
  for (const [a, b] of bonds) {
    if (!inside.has(a) || !inside.has(b)) continue;
    want(a, b, 1);
    next.get(a)!.push(b);
    next.get(b)!.push(a);
  }
  for (const ring of rings) {
    if (!ring.every((atom) => inside.has(atom))) continue;
    const { length } = ring;
    const across = (steps: number) =>
      Math.sin((Math.PI * steps) / length) / Math.sin(Math.PI / length);
    for (let i = 0; i < length; i++) {
      for (let j = i + 2; j < length; j++) want(ring[i]!, ring[j]!, across(j - i));
    }
  }
  // Around the outside of several rings, a bit less open than a hexagon.
  for (const around of next.values()) {
    if (around.length > 3) continue;
    for (const a of around) for (const b of around) if (a < b) want(a, b, Math.sqrt(3));
  }

  const at = new Map<number, Spot>();
  const flat = project(members.map((atom) => atoms[atom]!));
  members.forEach((atom, i) => at.set(atom, flat[i]!));
  const constraints = [...wanted.values()];
  for (let round = 0; round < 400; round++) {
    for (const { a, b, length } of constraints) {
      const [p, q] = [at.get(a)!, at.get(b)!];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const now = Math.hypot(dx, dy) || 1e-3;
      const share = ((now - length) / now) * (length === 1 ? 0.5 : 0.2);
      p[0] += dx * share;
      p[1] += dy * share;
      q[0] -= dx * share;
      q[1] -= dy * share;
    }
  }
  return at;
}

/** Drop points onto the plane that fits them best, in units of a carbon–carbon bond. */
function project(points: readonly ArrayLike<number>[]): Spot[] {
  const middle = [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k]! / points.length, 0));
  const moved = points.map((p) => [0, 1, 2].map((k) => p[k]! - middle[k]!));
  const spread = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => moved.reduce((sum, p) => sum + p[i]! * p[j]!, 0)),
  );
  const first = principal(spread, [1, 0.7, 0.4]);
  const strength = length(times(spread, first));
  const rest = spread.map((row, i) =>
    row.map((value, j) => value - strength * first[i]! * first[j]!),
  );
  const second = principal(rest, [0.3, 1, -0.6]);
  // Both at right angles, also for a molecule that is as wide as it is long.
  const along = second.reduce((sum, value, k) => sum + value * first[k]!, 0);
  const side = unit(second.map((value, k) => value - along * first[k]!));
  return moved.map((p) => {
    const on = (axis: readonly number[]) => axis.reduce((sum, v, k) => sum + v * p[k]!, 0) / 1.45;
    return [on(first), on(side)];
  });
}

const length = (v: readonly number[]) => Math.hypot(...v);
const unit = (v: readonly number[]) => v.map((value) => value / (length(v) || 1));
const times = (m: readonly (readonly number[])[], v: readonly number[]) =>
  m.map((row) => row.reduce((sum, value, k) => sum + value * v[k]!, 0));

function principal(m: readonly (readonly number[])[], start: readonly number[]): number[] {
  let v = unit(start);
  for (let i = 0; i < 200; i++) {
    const turned = times(m, v);
    if (length(turned) < 1e-9) break;
    v = unit(turned);
  }
  return v;
}

/** How badly parts lie on each other. */
function trouble(at: readonly (Spot | null)[], bonds: Molecule['bonds'], bonded: Set<string>) {
  let sum = 0;
  for (let i = 0; i < at.length; i++) {
    const p = at[i];
    if (!p) continue;
    for (let j = i + 1; j < at.length; j++) {
      const q = at[j];
      if (!q || bonded.has(`${i}/${j}`)) continue;
      const apart = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (apart < APART) sum += 1 + 4 * (APART - apart);
      // Given the choice, stretched out is easier to read.
      sum += 0.002 / (0.2 + apart);
    }
  }
  bonds.forEach(([a, b], i) => {
    for (const [c, d] of bonds.slice(i + 1)) {
      if (a === c || a === d || b === c || b === d) continue;
      const [p, q, r, s] = [at[a], at[b], at[c], at[d]];
      if (p && q && r && s && crosses(p, q, r, s)) sum += 5;
    }
  });
  return sum;
}

function crosses(p: Spot, q: Spot, r: Spot, s: Spot): boolean {
  const turn = (a: Spot, b: Spot, c: Spot) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return turn(p, q, r) * turn(p, q, s) < 0 && turn(r, s, p) * turn(r, s, q) < 0;
}

/** Fold parts over, or turn them, about bonds that aren't in rings while that helps. */
function untangle(
  at: (Spot | null)[],
  next: readonly (readonly number[])[],
  bonds: Molecule['bonds'],
  system: Int32Array,
): void {
  const bonded = new Set(bonds.map(([a, b]) => (a < b ? `${a}/${b}` : `${b}/${a}`)));
  const joints = bonds.flatMap(([a, b]) => {
    if (!at[a] || !at[b] || next[a]!.length < 2 || next[b]!.length < 2) return [];
    if (system[a]! >= 0 && system[a] === system[b]) return [];
    const beyond = sideOf(b, a);
    if (beyond.includes(a)) return [];
    const others = sideOf(a, b);
    return [
      beyond.length <= others.length ? { a, b, moved: beyond } : { a: b, b: a, moved: others },
    ];
  });
  const changes = [fold, ...[60, -60, 120, -120].map((angle) => turnBy(angle * DEGREE))];
  let now = trouble(at, bonds, bonded);
  for (let round = 0; round < 6; round++) {
    let better = false;
    for (const { a, b, moved } of joints) {
      for (const change of changes) {
        const before = moved.map((atom) => [...at[atom]!] as Spot);
        change(moved, at[a]!, at[b]!);
        const then = trouble(at, bonds, bonded);
        // A bond that points elsewhere looks odd, so that has to undo an overlap.
        if (then < now - (change === fold ? 1e-6 : 0.9)) {
          now = then;
          better = true;
        } else moved.forEach((atom, i) => (at[atom] = before[i]!));
      }
    }
    if (!better) break;
  }

  function sideOf(start: number, without: number): number[] {
    const seen = new Set([start]);
    const queue = [start];
    for (const atom of queue) {
      for (const other of next[atom]!) {
        if (seen.has(other) || (atom === start && other === without)) continue;
        seen.add(other);
        queue.push(other);
      }
    }
    return queue;
  }

  /** Mirror at the line through the bond. */
  function fold(moved: readonly number[], p: Spot, q: Spot): void {
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const whole = dx * dx + dy * dy;
    const [px, py] = p;
    for (const atom of moved) {
      const [x, y] = at[atom]!;
      const along = ((x - px) * dx + (y - py) * dy) / whole;
      at[atom] = [2 * (px + along * dx) - x, 2 * (py + along * dy) - y];
    }
  }

  function turnBy(angle: number) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return (moved: readonly number[], [px, py]: Spot) => {
      for (const atom of moved) {
        const [dx, dy] = [at[atom]![0] - px, at[atom]![1] - py];
        at[atom] = [px + dx * cos - dy * sin, py + dx * sin + dy * cos];
      }
    };
  }
}

/** Around the middle, and wider than it is high. */
function centered(at: readonly Spot[]): Point[] {
  const middle = [0, 1].map((k) => at.reduce((sum, spot) => sum + spot[k]! / at.length, 0));
  let [xx, xy, yy] = [0, 0, 0];
  for (const [x, y] of at) {
    const [dx, dy] = [x - middle[0]!, y - middle[1]!];
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }
  // By steps of 30 degrees, which keeps bonds where people draw them.
  const angle = Math.round(Math.atan2(2 * xy, xx - yy) / 2 / (30 * DEGREE)) * 30 * DEGREE;
  const [cos, sin] = [Math.cos(-angle), Math.sin(-angle)];
  return at.map(([x, y]) => {
    const [dx, dy] = [x - middle[0]!, y - middle[1]!];
    return [dx * cos - dy * sin, dx * sin + dy * cos];
  });
}
