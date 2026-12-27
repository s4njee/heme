import type { Mask } from './atom-space';

const MAX_CELLS = 2_000_000;

/**
 * Which of `candidates` lie within `distance` of an atom in `targets`, the limit included.
 *
 * Targets are sorted into a grid of cubes at least `distance` wide, so only the 27 cubes around a
 * candidate have to be searched.
 */
export function within(
  positions: Float32Array,
  candidates: Mask,
  targets: Mask,
  distance: number,
): Mask {
  const found = new Uint8Array(candidates.length);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let atom = 0; atom < targets.length; atom++) {
    if (!targets[atom]) continue;
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[atom * 3 + axis]!;
      if (value < low[axis]!) low[axis] = value;
      if (value > high[axis]!) high[axis] = value;
    }
  }
  if (low[0] === Infinity) return found;

  const extent = low.map((value, axis) => high[axis]! - value);
  let width = Math.max(distance, 1);
  const cells = () => extent.map((length) => Math.floor(length / width) + 1);
  while (cells().reduce((a, b) => a * b) > MAX_CELLS) width *= 1.5;
  const [nx, ny, nz] = cells() as [number, number, number];
  const cellOf = (atom: number, axis: number) =>
    Math.floor((positions[atom * 3 + axis]! - low[axis]!) / width);

  // Each cell is a linked list: its first target, and for each target the next one.
  const first = new Int32Array(nx * ny * nz).fill(-1);
  const next = new Int32Array(targets.length);
  for (let atom = 0; atom < targets.length; atom++) {
    if (!targets[atom]) continue;
    const cell = (cellOf(atom, 2) * ny + cellOf(atom, 1)) * nx + cellOf(atom, 0);
    next[atom] = first[cell]!;
    first[cell] = atom;
  }

  const limit = distance * distance;
  const isNear = (atom: number): boolean => {
    const x = positions[atom * 3]!;
    const y = positions[atom * 3 + 1]!;
    const z = positions[atom * 3 + 2]!;
    const [cx, cy, cz] = [cellOf(atom, 0), cellOf(atom, 1), cellOf(atom, 2)];
    for (let k = Math.max(0, cz - 1); k <= Math.min(nz - 1, cz + 1); k++) {
      for (let j = Math.max(0, cy - 1); j <= Math.min(ny - 1, cy + 1); j++) {
        for (let i = Math.max(0, cx - 1); i <= Math.min(nx - 1, cx + 1); i++) {
          for (let t = first[(k * ny + j) * nx + i]!; t >= 0; t = next[t]!) {
            const dx = positions[t * 3]! - x;
            const dy = positions[t * 3 + 1]! - y;
            const dz = positions[t * 3 + 2]! - z;
            if (dx * dx + dy * dy + dz * dz <= limit) return true;
          }
        }
      }
    }
    return false;
  };
  for (let atom = 0; atom < candidates.length; atom++) {
    if (candidates[atom] && isNear(atom)) found[atom] = 1;
  }
  return found;
}
