/**
 * The outline of where a field is above 0, by marching squares: the d of an SVG path to fill with
 * the evenodd rule. `field` has `size` × `size` values, x first. Outlines close at the edges.
 */
export function outline(
  field: Float32Array,
  size: number,
  toX: (x: number) => number,
  toY: (y: number) => number,
): string {
  // A border of values below 0 closes what goes on past an edge.
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= size || y >= size ? -1e-6 : field[x * size + y]!;
  const clamp = (value: number) => Math.min(Math.max(value, 0), size - 1);
  const points: (readonly [number, number])[] = [];
  const ids = new Map<string, number>();
  const next = new Map<number, number>();
  /** Where the outline crosses the side of a square between two values. */
  const crossing = (x: number, y: number, right: boolean): number => {
    const key = `${x},${y},${right}`;
    const known = ids.get(key);
    if (known !== undefined) return known;
    const [a, b] = [at(x, y), right ? at(x + 1, y) : at(x, y + 1)];
    const part = a / (a - b);
    ids.set(key, points.length);
    return points.push([clamp(x + (right ? part : 0)), clamp(y + (right ? 0 : part))]) - 1;
  };
  for (let x = -1; x < size; x++) {
    for (let y = -1; y < size; y++) {
      const sides = [
        () => crossing(x, y, true),
        () => crossing(x + 1, y, false),
        () => crossing(x, y + 1, true),
        () => crossing(x, y, false),
      ];
      const corners = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)].map((v) => v > 0);
      // Going around the square, the outline leaves through a side where it goes from in to out,
      // and comes in where it goes from out to in. The inside stays on the left.
      const out: number[] = [];
      const back: number[] = [];
      corners.forEach((inside, i) => {
        const after = corners[(i + 1) % 4]!;
        if (inside && !after) out.push(i);
        if (!inside && after) back.push(i);
      });
      out.forEach((side, i) => next.set(sides[side]!(), sides[back[i]!]!()));
    }
  }

  let path = '';
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const loop: string[] = [];
    for (let now = start; next.has(now);) {
      const [x, y] = points[now]!;
      loop.push(`${toX(x).toFixed(1)} ${toY(y).toFixed(1)}`);
      const then = next.get(now)!;
      next.delete(now);
      now = then;
    }
    if (loop.length > 2) path += `M${loop.join('L')}Z`;
  }
  return path;
}
