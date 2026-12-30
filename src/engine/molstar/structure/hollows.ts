import { NARROW, WIDE } from '../../hollows';

/**
 * The empty space inside a molecule: channels, pockets and closed cavities.
 *
 * A place counts if a water molecule fits there and there are walls around it in nearly all
 * directions. How many directions decides where a pocket ends and the outside begins, which nothing
 * in nature says exactly, so volumes are rough.
 */

export interface HollowJob {
  /** x, y and z of each atom of the walls, one after the other. */
  readonly positions: Float32Array;
  readonly radii: Float32Array;
  /** The same three numbers for each atom that hollows have to be near, or null for all of them. */
  readonly near: Float32Array | null;
  /** How far apart walls may be, in ångströms. */
  readonly width: number;
}

export interface Hollows {
  /**
   * Two bytes for each sample: how much of a hollow is there, and how wide it is, from `NARROW` at
   * 0 to `WIDE` at 255. The first axis changes fastest.
   */
  readonly cells: Uint8Array<ArrayBuffer>;
  readonly size: readonly [number, number, number];
  /** From sample numbers to ångströms: 16 numbers, column by column. */
  readonly toSpace: readonly number[];
  /** What holds them all: a middle and a radius. */
  readonly sphere: readonly [x: number, y: number, z: number, radius: number];
  /** Of each hollow, in Å³, from the largest. */
  readonly volumes: Float32Array<ArrayBuffer>;
}

/** Of a water molecule, a little less than usual, as walls give way. */
const PROBE = 1.2;
/** Gaps between atoms that are narrower than this belong to the wall. */
const CHINK = 0.6;
/** Samples are this far apart, or further if there would be more than `MOST`. */
const SPACING = 0.7;
const MOST = 3_000_000;
/** The share of directions with a wall where a hollow begins, and where all of it is there. */
const OPEN = 0.8;
const CLOSED = 0.92;
/** Smaller ones, in Å³, are only bubbles between side chains. */
const SMALLEST = 90;
/** Next to a large one, those with less than this share of it aren't what one looks for. */
const LEAST = 0.06;
const MOST_HOLLOWS = 12;
/** How near to what was named a hollow has to come, how far it is shown, and where that ends. */
const NEAR = { touches: 4, shown: 9, ends: 13 };

/** Null if there are none. */
export function computeHollows(job: HollowJob): Hollows | null {
  const { positions, near, width } = job;
  if (positions.length === 0) return null;
  const grid = gridAround(positions);
  const { spacing, size, count } = grid;
  const room = roomIn(job, grid);
  const closed = closedness(room, grid, width);

  const inside = new Uint8Array(count);
  for (let i = 0; i < count; i++) if (room[i]! >= PROBE && closed[i]! >= OPEN) inside[i] = 1;
  const reach = near && awayFrom(near, grid, NEAR.ends);
  const chosen = choose(groupsOf(inside, grid), spacing, reach);
  if (chosen.length === 0) return null;

  // A water molecule is larger than its middle, and so is the space that it can be in.
  const amount = new Float32Array(count);
  const around = ball(PROBE / spacing, size);
  const volumes = chosen.map((cells) => {
    let filled = 0;
    for (const cell of cells) {
      const share = smooth(OPEN - 0.02, CLOSED, closed[cell]!);
      for (const { by } of around) {
        const at = cell + by;
        if (room[at]! < 0) continue;
        if (amount[at] === 0) filled++;
        amount[at] = Math.max(amount[at]!, 0.15 + 0.85 * share);
      }
    }
    return filled * spacing ** 3;
  });
  if (reach) {
    for (let i = 0; i < count; i++) amount[i]! *= 1 - smooth(NEAR.shown, NEAR.ends, reach[i]!);
  }
  const widths = widthsOf(room, chosen, grid);
  soften(amount, grid);
  soften(widths, grid);
  soften(widths, grid);
  return { ...cut(amount, widths, grid), volumes: Float32Array.from(volumes).sort().reverse() };
}

type Triple = [number, number, number];

interface Grid {
  readonly origin: Triple;
  readonly spacing: number;
  readonly size: Triple;
  readonly count: number;
}

/** Samples around all atoms, with some left on each side so that nothing has to look for the edge. */
function gridAround(positions: Float32Array): Grid {
  const low: Triple = [Infinity, Infinity, Infinity];
  const high: Triple = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    low[axis] = Math.min(low[axis]!, positions[i]!);
    high[axis] = Math.max(high[axis]!, positions[i]!);
  }
  const wide = low.map((value, axis) => high[axis]! - value + 8);
  const spacing = Math.max(SPACING, Math.cbrt((wide[0]! * wide[1]! * wide[2]!) / MOST));
  const size = wide.map((value) => Math.ceil(value / spacing) + 6) as Triple;
  const origin = low.map((value) => value - 4 - 3 * spacing) as Triple;
  return { origin, spacing, size, count: size[0] * size[1] * size[2] };
}

/** Visit the samples within `reach` of a place, with how far away they are, squared. */
function visit(
  { origin, spacing, size }: Grid,
  [x, y, z]: Triple,
  reach: number,
  each: (index: number, squared: number) => void,
): void {
  const at = [x, y, z].map((value, axis) => (value - origin[axis]!) / spacing) as Triple;
  const far = reach / spacing;
  const from = at.map((value) => Math.max(0, Math.ceil(value - far))) as Triple;
  const to = at.map((value, axis) => Math.min(size[axis]! - 1, Math.floor(value + far))) as Triple;
  for (let k = from[2]; k <= to[2]; k++) {
    const dz = (k - at[2]) ** 2;
    for (let j = from[1]; j <= to[1]; j++) {
      const dy = dz + (j - at[1]) ** 2;
      const row = size[0] * (j + size[1] * k);
      for (let i = from[0]; i <= to[0]; i++) {
        const squared = dy + (i - at[0]) ** 2;
        if (squared <= far * far) each(row + i, squared * spacing * spacing);
      }
    }
  }
}

/** How far each sample is from the surface of the nearest atom, up to half of `WIDE`. */
function roomIn({ positions, radii }: HollowJob, grid: Grid): Float32Array {
  const most = WIDE / 2;
  const room = new Float32Array(grid.count).fill(most);
  radii.forEach((radius, atom) => {
    const place = positions.subarray(atom * 3, atom * 3 + 3) as unknown as Triple;
    visit(grid, [place[0], place[1], place[2]], radius + most, (index, squared) => {
      // Roots are slow, and most of them would change nothing.
      const now = room[index]! + radius;
      if (squared < now * now) room[index] = Math.sqrt(squared) - radius;
    });
  });
  return room;
}

/** How far each sample is from the nearest of these places, up to `most`. */
function awayFrom(places: Float32Array, grid: Grid, most: number): Float32Array {
  const away = new Float32Array(grid.count).fill(most);
  for (let i = 0; i < places.length; i += 3) {
    visit(grid, [places[i]!, places[i + 1]!, places[i + 2]!], most, (index, squared) => {
      if (squared < away[index]! ** 2) away[index] = Math.sqrt(squared);
    });
  }
  return away;
}

/** Along edges and diagonals, and between those: 49 lines, each looked along both ways. */
const LINES = (() => {
  const lines: Triple[] = [];
  for (let x = -2; x <= 2; x++)
    for (let y = -2; y <= 2; y++)
      for (let z = 0; z <= 2; z++) {
        if (z === 0 && (y < 0 || (y === 0 && x <= 0))) continue;
        // Those that are twice as long as another go the same way.
        if ([x, y, z].every((value) => value % 2 === 0)) continue;
        lines.push([x, y, z]);
      }
  return lines;
})();

/** In what share of all directions there is a wall within `width` of each sample. */
function closedness(room: Float32Array, { size, spacing, count }: Grid, width: number) {
  const hits = new Uint8Array(count);
  // How far the last wall is behind, along one direction. Nothing is behind the edge, where there
  // are no atoms, so that samples there are left out.
  const behind = new Float32Array(count).fill(Infinity);
  const isWall = Uint8Array.from(room, (free) => (free < CHINK ? 1 : 0));
  const [ni, nj, nk] = size;
  for (const line of LINES) {
    const length = Math.hypot(...line) * spacing;
    const [di, dj, dk] = line;
    const step = di + ni * (dj + nj * dk);
    // Go so that the sample behind was always visited already.
    const forward = dk > 0 || (dk === 0 && (dj > 0 || (dj === 0 && di > 0)));
    for (const sense of [1, -1]) {
      const by = step * sense;
      const next = forward === sense > 0 ? 1 : -1;
      for (let c = 2; c < nk - 2; c++) {
        const k = next > 0 ? c : nk - 1 - c;
        for (let b = 2; b < nj - 2; b++) {
          const j = next > 0 ? b : nj - 1 - b;
          let at = ni * (j + nj * k) + (next > 0 ? 2 : ni - 3);
          for (let a = 4; a < ni; a++, at += next) {
            if (isWall[at] === 1) {
              behind[at] = 0;
              continue;
            }
            const far = behind[at - by]! + length;
            behind[at] = far;
            if (far <= width) hits[at]!++;
          }
        }
      }
    }
  }
  return Float32Array.from(hits, (hit) => hit / (2 * LINES.length));
}

/** Samples that touch each other. */
function groupsOf(inside: Uint8Array, { size, count }: Grid): number[][] {
  const steps = [1, -1, size[0], -size[0], size[0] * size[1], -size[0] * size[1]];
  const groups: number[][] = [];
  for (let start = 0; start < count; start++) {
    if (inside[start] !== 1) continue;
    inside[start] = 2;
    const group = [start];
    for (let next = 0; next < group.length; next++) {
      for (const step of steps) {
        const at = group[next]! + step;
        if (inside[at] !== 1) continue;
        inside[at] = 2;
        group.push(at);
      }
    }
    groups.push(group);
  }
  return groups;
}

function choose(groups: number[][], spacing: number, away: Float32Array | null): number[][] {
  // The middles of water molecules take up less room than the molecules, so this is generous.
  const least = SMALLEST / 6 / spacing ** 3;
  const found = groups
    .filter((group) => group.length >= (away ? least / 2 : least))
    .filter((group) => !away || group.some((cell) => away[cell]! < NEAR.touches))
    .sort((a, b) => b.length - a.length);
  const largest = found[0]?.length ?? 0;
  return found
    .filter((group) => away !== null || group.length >= LEAST * largest)
    .slice(0, MOST_HOLLOWS);
}

/** How wide the hollows are: at each place, what the largest ball is that fits and has it inside. */
function widthsOf(room: Float32Array, groups: number[][], grid: Grid): Float32Array {
  const { size, spacing, count } = grid;
  const widths = new Float32Array(count);
  const beside = ball(1.8, size).filter(({ by }) => by !== 0);
  for (const cell of groups.flat()) {
    const here = room[cell]!;
    // Balls around any other place are inside of these, or nearly.
    if (beside.some(({ by }) => room[cell + by]! > here + 0.05)) continue;
    const k = Math.floor(cell / (size[0] * size[1]));
    const j = Math.floor(cell / size[0]) % size[1];
    const place = [cell % size[0], j, k].map((at, axis) => grid.origin[axis]! + at * spacing);
    visit(grid, place as Triple, here + spacing, (index) => {
      widths[index] = Math.max(widths[index]!, here);
    });
  }
  for (let i = 0; i < count; i++) widths[i] = Math.max(widths[i]!, Math.max(0, room[i]!));
  return widths;
}

/** The steps to the samples within so many of one. */
function ball(radius: number, size: Triple): { readonly by: number }[] {
  const steps: { by: number }[] = [];
  const most = Math.floor(radius);
  for (let k = -most; k <= most; k++)
    for (let j = -most; j <= most; j++)
      for (let i = -most; i <= most; i++) {
        if (i * i + j * j + k * k <= radius * radius) {
          steps.push({ by: i + size[0] * (j + size[1] * k) });
        }
      }
  return steps;
}

/** Mix each sample with those beside it, along one axis after the other. */
function soften(values: Float32Array, { size, count }: Grid): void {
  const before = new Float32Array(count);
  for (const step of [1, size[0], size[0] * size[1]]) {
    before.set(values);
    for (let i = step; i < count - step; i++) {
      values[i] = 0.5 * before[i]! + 0.25 * (before[i - step]! + before[i + step]!);
    }
  }
}

/** Only the part of the grid that has something in it. */
function cut(amount: Float32Array, widths: Float32Array, grid: Grid): Omit<Hollows, 'volumes'> {
  const { origin, spacing, size } = grid;
  const low: Triple = [...size];
  const high: Triple = [0, 0, 0];
  const each = (see: (index: number, place: Triple) => void) => {
    for (let k = 0, index = 0; k < size[2]; k++)
      for (let j = 0; j < size[1]; j++)
        for (let i = 0; i < size[0]; i++, index++) if (amount[index]! > 0) see(index, [i, j, k]);
  };
  each((_, place) =>
    place.forEach((at, axis) => {
      low[axis] = Math.min(low[axis]!, at);
      high[axis] = Math.max(high[axis]!, at);
    }),
  );
  const wide = low.map((at, axis) => high[axis]! - at + 1) as Triple;
  const cells = new Uint8Array(2 * wide[0] * wide[1] * wide[2]);
  for (let k = low[2], at = 0; k <= high[2]; k++)
    for (let j = low[1]; j <= high[1]; j++)
      for (let i = low[0]; i <= high[0]; i++) {
        const index = i + size[0] * (j + size[1] * k);
        cells[at++] = Math.round(255 * Math.min(1, amount[index]!));
        const share = (2 * widths[index]! - NARROW) / (WIDE - NARROW);
        cells[at++] = Math.round(255 * Math.max(0, Math.min(1, share)));
      }
  const middle = low.map((at, axis) => (at + high[axis]!) / 2) as Triple;
  let furthest = 0;
  each((_, place) => {
    const away = Math.hypot(...place.map((at, axis) => at - middle[axis]!));
    furthest = Math.max(furthest, away);
  });
  const put = (at: number, axis: number) => origin[axis]! + at * spacing;
  const corner = low.map(put) as Triple;
  // prettier-ignore
  const toSpace = [
    spacing, 0, 0, 0,
    0, spacing, 0, 0,
    0, 0, spacing, 0,
    ...corner, 1,
  ];
  const [x, y, z] = middle.map(put) as Triple;
  return { cells, size: wide, toSpace, sphere: [x, y, z, furthest * spacing] };
}

const smooth = (from: number, to: number, value: number) => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
