/** Folds a direction into two numbers of 16 bits, by laying a ball out flat on an octahedron. */
export function foldNormal(x: number, y: number, z: number): number {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let [u, v] = [x / sum, y / sum];
  if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  const short = (value: number) => Math.round(value * 32767) & 0xffff;
  return (short(u) | (short(v) << 16)) >>> 0;
}

export function unfoldNormal(folded: number): readonly [number, number, number] {
  const short = (value: number) => ((value << 16) >> 16) / 32767;
  let [x, y] = [short(folded), short(folded >>> 16)];
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
