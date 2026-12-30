import { Cells, COULOMB, type Point, type PotentialJob, PROBE, sphere } from './electrostatics';

/**
 * Lines that follow the electric field around a molecule, from positive to negative charges.
 *
 * The field is that of the same rough potential that things are coloured by: Coulomb's law, with
 * water as a dielectric that grows with distance. How close the lines are says nothing about how
 * strong it is, because they are spread evenly to be seen; how bright they are does.
 */

export interface FieldJob extends Pick<PotentialJob, 'x' | 'y' | 'z' | 'radius' | 'charges'> {
  /** Three numbers for each atom that lines have to begin or end near, or null for all of them. */
  readonly near: Float32Array | null;
}

export interface FieldLines {
  /** `FIELD_NUMBERS` for each point: see `write`. One line comes after the other. */
  readonly points: Float32Array<ArrayBuffer>;
  readonly lines: number;
  /** What holds them all: a middle and a radius. */
  readonly sphere: readonly [x: number, y: number, z: number, radius: number];
}

/**
 * x, y, z, and the number of the line; then the potential from -1 to 1, how far a spark has come
 * when it gets here, how strong the field is from 0 to 1, and how much of the line there is, which
 * fades where it goes on without end.
 */
export const FIELD_NUMBERS = 8;

/** Charges further away than this count for nothing, and those before it for less and less. */
const REACH = 40;
/** In ångströms. */
const STEP = 0.5;
/** Every so many steps become a point of the line. */
const KEPT = 2;
/** At a charge, a line has arrived. */
const ARRIVED = 1.3;
/** How far a line may go within the molecule before it ends there. */
const DEEP = 5;
/** Shorter ones, outside the molecule, would only look like fluff. */
const SHORTEST = { all: 9, near: 5 };
const LONGEST = 110;
/** In kcal/(mol·e·Å). Weaker than this, a line ends in the open. */
const WEAKEST = 0.02;
const STRONGEST = 6;
/** Of the potential, where colours are nearly full. */
const FULL = 0.9;
/** Over how many points a line fades that ends in the open. */
const FADING = 16;

/** How many places to try, and how many lines to keep. */
const TRIED = 700;
const MOST = 170;
/**
 * How near lines begin or end to what was named. Something deep inside has few places around it, so
 * then others further away count too.
 */
const NEAR = [7, 10, 14];
/** So many lines are enough to see where they lead. */
const ENOUGH = 14;
/** Lines that run closer than this to another for most of their way are left out. */
const APART = { all: 3.6, near: 1.8 };

interface Line {
  readonly points: readonly Point[];
  /** Whether either end is at a charge, or else in the open. */
  readonly closed: readonly [boolean, boolean];
  /** How much of it is outside. */
  readonly outside: number;
}

/** Null if there are no charges, or no lines between them that are worth drawing. */
export function computeFieldLines(job: FieldJob): FieldLines | null {
  if (job.charges.length === 0) return null;
  const space = new Space(job);
  let kept: Line[] = [];
  for (const reach of job.near ? NEAR : [Infinity]) {
    if (kept.length < ENOUGH) kept = linesFrom(job, space, reach);
  }
  return kept.length > 0 ? write(kept, space) : null;
}

/** Lines through places that are within `reach` of what was named. */
function linesFrom(job: FieldJob, space: Space, reach: number): Line[] {
  const shortest = job.near ? SHORTEST.near : SHORTEST.all;
  const found = placesAround(job, space, reach)
    .map((place) => space.trace(place))
    .filter((line) => line.outside >= shortest)
    // Those that go far say most, and those that arrive somewhere more than those that don't.
    .sort((a, b) => worth(b) - worth(a));
  const apart = job.near ? APART.near : APART.all;
  const taken = new Crowd(apart);
  const kept: Line[] = [];
  for (const line of found) {
    if (kept.length === MOST) break;
    if (taken.share(line.points) > 0.4) continue;
    taken.add(line.points);
    kept.push(line);
  }
  return kept;
}

const worth = ({ outside, closed }: Line) =>
  Math.min(outside, 45) * (closed[0] && closed[1] ? 1 : 0.45);

/** The atoms and the charges, and the field between them. */
class Space {
  private readonly atoms: Cells;
  private readonly sources: Cells;

  constructor(private readonly job: FieldJob) {
    const { x, y, z, radius, charges } = job;
    let largest = 0;
    for (const r of radius) largest = Math.max(largest, r);
    this.atoms = new Cells(x.length, (i) => [x[i]!, y[i]!, z[i]!], largest + PROBE);
    this.sources = new Cells(
      charges.length / 4,
      (i) => [charges[i * 4]!, charges[i * 4 + 1]!, charges[i * 4 + 2]!],
      REACH,
    );
  }

  /** Whether an atom is within its radius and `more` of a place. */
  covers(place: Point, more: number, but = -1): boolean {
    const { x, y, z, radius } = this.job;
    let covered = false;
    this.atoms.forEachNear(place, (i) => {
      if (covered || i === but) return;
      const limit = radius[i]! + Math.min(more, PROBE);
      const [dx, dy, dz] = [x[i]! - place[0], y[i]! - place[1], z[i]! - place[2]];
      covered = dx * dx + dy * dy + dz * dz < limit * limit;
    });
    return covered;
  }

  /** The field, the potential, and how far the nearest charge is with the sign `wanted`. */
  at(place: Point, wanted: number) {
    const { charges } = this.job;
    let [ex, ey, ez, potential, nearest] = [0, 0, 0, 0, Infinity];
    this.sources.forEachNear(place, (i) => {
      const dx = place[0] - charges[i * 4]!;
      const dy = place[1] - charges[i * 4 + 1]!;
      const dz = place[2] - charges[i * 4 + 2]!;
      const squared = dx * dx + dy * dy + dz * dz;
      if (squared > REACH * REACH) return;
      const charge = charges[i * 4 + 3]!;
      if (charge * wanted > 0) nearest = Math.min(nearest, squared);
      const part = 1 - squared / (REACH * REACH);
      const share = (charge * part * part) / Math.max(squared, 1);
      potential += share;
      const pull = (2 * share) / Math.max(squared, 1);
      ex += dx * pull;
      ey += dy * pull;
      ez += dz * pull;
    });
    const strength = Math.hypot(ex, ey, ez);
    return {
      way: strength > 0 ? ([ex / strength, ey / strength, ez / strength] as const) : null,
      strength: strength * COULOMB,
      potential: potential * COULOMB,
      nearest: Math.sqrt(nearest),
    };
  }

  /** The line through a place, from where it begins to where it ends. */
  trace(place: Point): Line {
    const back = this.follow(place, -1);
    const on = this.follow(place, 1);
    const outside = back.outside + on.outside;
    return {
      points: [...back.points.reverse(), place, ...on.points],
      closed: [back.arrived, on.arrived],
      outside,
    };
  }

  /** Go along the field, or against it, with small steps that look half a step ahead. */
  private follow(start: Point, sense: 1 | -1) {
    const points: Point[] = [];
    let [place, outside, inside] = [start, 0, 0];
    let before: Point | null = null;
    for (let step = 1; step * STEP < LONGEST; step++) {
      // Along the field there are negative charges at the end.
      const here = this.at(place, -sense);
      if (here.nearest < ARRIVED) return { points, outside, arrived: true };
      if (!here.way || here.strength < WEAKEST) break;
      const half = moved(place, here.way, (sense * STEP) / 2);
      const { way } = this.at(half, -sense);
      // Where the field turns around, there is no way on.
      if (!way || (before && dot(before, way) < -0.2)) break;
      before = way;
      place = moved(place, way, sense * STEP);
      if (this.covers(place, 0)) inside += STEP;
      else {
        outside += STEP;
        inside = 0;
      }
      if (inside > DEEP) return { points, outside, arrived: true };
      if (step % KEPT === 0) points.push(place);
    }
    return { points, outside, arrived: false };
  }
}

/** Places just outside the molecule, spread evenly over it. */
function placesAround(job: FieldJob, space: Space, reach: number): Point[] {
  const { x, y, z, radius, near } = job;
  const directions = sphere(12);
  const named =
    near &&
    new Cells(near.length / 3, (i) => [near[i * 3]!, near[i * 3 + 1]!, near[i * 3 + 2]!], reach);
  const isNear = (place: Point) => {
    if (!named) return true;
    let found = false;
    named.forEachNear(place, (i) => {
      const apart = Math.hypot(
        near[i * 3]! - place[0],
        near[i * 3 + 1]! - place[1],
        near[i * 3 + 2]! - place[2],
      );
      found ||= apart < reach;
    });
    return found;
  };

  const open: Point[] = [];
  // Large molecules have more places than could be tried, so only some of their atoms count.
  const skip = near ? 1 : Math.max(1, Math.floor(x.length / 12_000));
  for (let atom = 0; atom < x.length; atom += skip) {
    const middle: Point = [x[atom]!, y[atom]!, z[atom]!];
    if (named && !isNear(middle)) continue;
    for (const direction of directions) {
      const place = moved(middle, direction, radius[atom]! + PROBE);
      if (isNear(place) && !space.covers(place, PROBE - 0.01, atom)) open.push(place);
    }
  }
  // Take ever closer ones until there are enough.
  for (let apart = 12; ; apart *= 0.8) {
    const taken = thinned(open, apart);
    if (taken.length >= TRIED || apart < 1.2) return taken.slice(0, TRIED);
  }
}

/** Some of `places`, none of which is closer than `apart` to another. */
function thinned(places: readonly Point[], apart: number): Point[] {
  const crowd = new Crowd(apart);
  const kept: Point[] = [];
  // In an order that has nothing to do with where they are, but is the same each time.
  const stride = strideFor(places.length);
  for (let n = 0, i = 0; n < places.length; n++, i = (i + stride) % places.length) {
    const place = places[i]!;
    if (crowd.share([place]) > 0) continue;
    crowd.add([place]);
    kept.push(place);
  }
  return kept;
}

/** Going round `count` things in steps of this gets to all of them. */
function strideFor(count: number): number {
  const common = (a: number, b: number): number => (b === 0 ? a : common(b, a % b));
  let stride = Math.max(1, Math.round(count * 0.618));
  while (common(count, stride) > 1) stride++;
  return stride;
}

/** Remembers points, and tells what share of others is near one. */
class Crowd {
  private readonly cells = new Map<string, Point[]>();

  constructor(private readonly apart: number) {}

  add(points: readonly Point[]): void {
    for (const point of points) {
      const key = this.indices(point).join();
      const cell = this.cells.get(key);
      if (cell) cell.push(point);
      else this.cells.set(key, [point]);
    }
  }

  share(points: readonly Point[]): number {
    return points.filter((point) => this.isNear(point)).length / Math.max(1, points.length);
  }

  private isNear(point: Point): boolean {
    const [i, j, k] = this.indices(point);
    for (let x = i - 1; x <= i + 1; x++)
      for (let y = j - 1; y <= j + 1; y++)
        for (let z = k - 1; z <= k + 1; z++)
          for (const other of this.cells.get(`${x},${y},${z}`) ?? []) {
            const [dx, dy, dz] = [other[0] - point[0], other[1] - point[1], other[2] - point[2]];
            if (dx * dx + dy * dy + dz * dz < this.apart * this.apart) return true;
          }
    return false;
  }

  private indices([x, y, z]: Point): [number, number, number] {
    const { apart } = this;
    return [Math.floor(x / apart), Math.floor(y / apart), Math.floor(z / apart)];
  }
}

function write(lines: readonly Line[], space: Space): FieldLines {
  const count = lines.reduce((sum, { points }) => sum + points.length, 0);
  const out = new Float32Array(count * FIELD_NUMBERS);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let at = 0;
  lines.forEach(({ points, closed }, number) => {
    // Sparks don't all start at once.
    let come = 100 * ((number * 0.618034) % 1);
    points.forEach((point, i) => {
      const { strength, potential } = space.at(point, 1);
      const strong =
        Math.log(Math.min(strength, STRONGEST) / WEAKEST) / Math.log(STRONGEST / WEAKEST);
      const share = Math.min(1, Math.max(0, strong));
      const before = points[i - 1];
      // They hurry where they are pulled hard.
      if (before) come += distance(before, point) / (0.7 + 0.9 * share);
      const shown =
        Math.min(1, closed[0] ? 1 : i / FADING) *
        Math.min(1, closed[1] ? 1 : (points.length - 1 - i) / FADING);
      out.set([...point, number, Math.tanh(potential / FULL), come, share, shown], at);
      at += FIELD_NUMBERS;
      point.forEach((value, axis) => {
        low[axis] = Math.min(low[axis]!, value);
        high[axis] = Math.max(high[axis]!, value);
      });
    });
  });
  const middle = low.map((value, axis) => (value + high[axis]!) / 2) as [number, number, number];
  const radius = Math.hypot(...low.map((value, axis) => high[axis]! - value)) / 2;
  return { points: out, lines: lines.length, sphere: [...middle, radius] };
}

const moved = ([x, y, z]: Point, [dx, dy, dz]: Point, by: number): Point => [
  x + dx * by,
  y + dy * by,
  z + dz * by,
];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
