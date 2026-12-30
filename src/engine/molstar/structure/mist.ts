import { type DensityMap } from './density';

/** What the worker needs to make mist of one level of a map. */
export interface MistJob {
  readonly map: DensityMap;
  readonly level: number;
  /** Three numbers for each atom that it stays near, or null for all of the map. */
  readonly around: Float32Array | null;
  readonly radius: number;
}

/** The part of a map to see as mist, ready for the graphics card. */
export interface MistCells {
  /**
   * Two bytes for each sample: how high the map is there, from `LOWEST` times the level at 0 to
   * `highest` times at 255, and how much of that is near enough to an atom. The first axis changes
   * fastest.
   */
  readonly cells: Uint8Array<ArrayBuffer>;
  readonly size: readonly [number, number, number];
  /** From sample numbers to ångströms: 16 numbers, column by column. */
  readonly toSpace: readonly number[];
  /** As a multiple of the level. */
  readonly highest: number;
  /** What holds everything above the level: its middle and its radius. */
  readonly sphere: readonly [x: number, y: number, z: number, radius: number];
}

/** Below this much of the level there is no mist, which leaves room for a soft edge. */
export const LOWEST = 0.5;
/** Metals tower over everything. This share of the samples is allowed to be cut off. */
const CUT = 0.02;
const HIGHEST = { least: 1.6, most: 12 };
/** How far from the atoms it starts to fade, as a share of the radius. */
const FADES = 0.5;
const BINS = 512;

type Triple = [number, number, number];

/** Null if nothing of the map is above the level there. */
export function computeMist({ map, level, around, radius }: MistJob): MistCells | null {
  const { values, size, order, toSpace, mean } = map;
  if (size.some((samples) => samples < 2) || level === mean) return null;
  const strides: Triple = [0, 0, 0];
  let stride = 1;
  for (const axis of [...order].reverse()) {
    strides[axis] = stride;
    stride *= size[axis]!;
  }
  const near = around && presence(map, around, radius);
  // Below the mean, a level counts downwards.
  const heightAt = (index: number) => (values[index]! - mean) / (level - mean);

  const low: Triple = [Infinity, Infinity, Infinity];
  const high: Triple = [-Infinity, -Infinity, -Infinity];
  const heights = new Uint32Array(BINS);
  let above = 0;
  const each = (visit: (i: number, j: number, k: number, height: number) => void) => {
    for (let k = 0; k < size[2]; k++)
      for (let j = 0; j < size[1]; j++)
        for (let i = 0; i < size[0]; i++) {
          if (near?.[i + size[0] * (j + size[1] * k)] === 0) continue;
          const height = heightAt(i * strides[0] + j * strides[1] + k * strides[2]);
          if (height >= 1) visit(i, j, k, height);
        }
  };
  each((i, j, k, height) => {
    above++;
    heights[Math.min(BINS - 1, Math.floor((height / HIGHEST.most) * BINS))]!++;
    [i, j, k].forEach((at, axis) => {
      low[axis] = Math.min(low[axis]!, at);
      high[axis] = Math.max(high[axis]!, at);
    });
  });
  if (above === 0) return null;

  let bin = BINS - 1;
  for (let cut = heights[bin]!; cut < above * CUT && bin > 0;) cut += heights[--bin]!;
  const highest = Math.max(HIGHEST.least, ((bin + 1) / BINS) * HIGHEST.most);

  // One sample more on each side, for the soft edge.
  const from = low.map((at) => Math.max(0, at - 1)) as Triple;
  const to = high.map((at, axis) => Math.min(size[axis]! - 1, at + 1)) as Triple;
  const wide = from.map((at, axis) => to[axis]! - at + 1) as Triple;
  const cells = new Uint8Array(wide[0] * wide[1] * wide[2] * 2);
  let at = 0;
  for (let k = from[2]; k <= to[2]; k++)
    for (let j = from[1]; j <= to[1]; j++)
      for (let i = from[0]; i <= to[0]; i++) {
        const height = heightAt(i * strides[0] + j * strides[1] + k * strides[2]);
        cells[at++] = clamp(((height - LOWEST) / (highest - LOWEST)) * 255);
        cells[at++] = near ? near[i + size[0] * (j + size[1] * k)]! : 255;
      }

  const place = (i: number, j: number, k: number): Triple => transform(toSpace, i, j, k);
  const middle = place((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2);
  let furthest = 0;
  each((i, j, k) => {
    const [x, y, z] = place(i, j, k);
    furthest = Math.max(
      furthest,
      (x - middle[0]) ** 2 + (y - middle[1]) ** 2 + (z - middle[2]) ** 2,
    );
  });
  const moved = [...toSpace];
  place(...from).forEach((value, axis) => (moved[12 + axis] = value));
  return {
    cells,
    size: wide,
    toSpace: moved,
    highest,
    sphere: [...middle, Math.sqrt(furthest)],
  };
}

const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

const transform = (m: readonly number[], i: number, j: number, k: number): Triple => [
  m[0]! * i + m[4]! * j + m[8]! * k + m[12]!,
  m[1]! * i + m[5]! * j + m[9]! * k + m[13]!,
  m[2]! * i + m[6]! * j + m[10]! * k + m[14]!,
];

/** How near each sample is to an atom: 255 close by, and 0 from `radius` on. */
function presence({ size, toSpace: m }: DensityMap, atoms: Float32Array, radius: number) {
  const near = new Uint8Array(size[0] * size[1] * size[2]);
  const columns = [0, 4, 8].map((at) => [m[at]!, m[at + 1]!, m[at + 2]!] as Triple);
  const [a, b, c] = columns as [Triple, Triple, Triple];
  const volume = dot(a, cross(b, c));
  // The rows of the way back. Their lengths say how many samples a distance is at the most.
  const back = [cross(b, c), cross(c, a), cross(a, b)].map(
    (row) => row.map((value) => value / volume) as Triple,
  );
  const reach = back.map((row) => radius * Math.hypot(...row));
  for (let atom = 0; atom < atoms.length; atom += 3) {
    const from = [
      atoms[atom]! - m[12]!,
      atoms[atom + 1]! - m[13]!,
      atoms[atom + 2]! - m[14]!,
    ] as Triple;
    const middle = back.map((row) => dot(row, from));
    const first = middle.map((at, axis) => Math.max(0, Math.ceil(at - reach[axis]!)));
    const last = middle.map((at, axis) => Math.min(size[axis]! - 1, Math.floor(at + reach[axis]!)));
    for (let k = first[2]!; k <= last[2]!; k++)
      for (let j = first[1]!; j <= last[1]!; j++)
        for (let i = first[0]!; i <= last[0]!; i++) {
          const x = a[0] * i + b[0] * j + c[0] * k - from[0];
          const y = a[1] * i + b[1] * j + c[1] * k - from[1];
          const z = a[2] * i + b[2] * j + c[2] * k - from[2];
          const away = Math.sqrt(x * x + y * y + z * z) / radius;
          if (away >= 1) continue;
          const index = i + size[0] * (j + size[1] * k);
          const value = Math.min(255, Math.ceil(((1 - away) / (1 - FADES)) * 255));
          if (value > near[index]!) near[index] = value;
        }
  }
  return near;
}

const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const cross = (a: Triple, b: Triple): Triple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
