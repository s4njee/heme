/** The little that the renderer needs to know about matrices, by columns. */

export type Matrix = Float64Array;

export function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Matrix {
  const out = new Float64Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row]! * b[column * 4 + k]!;
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

export function invert(m: ArrayLike<number>): Matrix {
  // By elimination, on a copy with the identity next to it.
  const rows = [0, 1, 2, 3].map((row) =>
    Array.from({ length: 8 }, (_, i) => (i < 4 ? m[i * 4 + row]! : i - 4 === row ? 1 : 0)),
  );
  for (let i = 0; i < 4; i++) {
    let best = i;
    for (let row = i + 1; row < 4; row++) {
      if (Math.abs(rows[row]![i]!) > Math.abs(rows[best]![i]!)) best = row;
    }
    [rows[i], rows[best]] = [rows[best]!, rows[i]!];
    const pivot = rows[i]![i]!;
    if (pivot === 0) throw new Error('This matrix can’t be turned around.');
    for (let j = 0; j < 8; j++) rows[i]![j]! /= pivot;
    for (let row = 0; row < 4; row++) {
      const factor = rows[row]![i]!;
      if (row === i || factor === 0) continue;
      for (let j = 0; j < 8; j++) rows[row]![j]! -= factor * rows[i]![j]!;
    }
  }
  return Float64Array.from({ length: 16 }, (_, i) => rows[i % 4]![4 + (i >> 2)]!);
}

/** A part of a picture, in its pixels, from the top left. */
export interface Part {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Of the whole picture. */
  readonly of: { readonly width: number; readonly height: number };
}

/**
 * Turns WebGL's projection, with depth from -1 to 1, into one with 1 at the near plane and 0 at
 * the far one. It can show only a part of the picture, and be moved by a fraction of a pixel.
 */
export function projectionFor(
  usual: ArrayLike<number>,
  part: Part,
  [dx, dy]: readonly [number, number] = [0, 0],
): Matrix {
  const { x, y, width, height, of } = part;
  const [sx, sy] = [of.width / width, of.height / height];
  const tx = sx - 1 - (2 * x) / width + (2 * dx) / width;
  const ty = 1 - sy + (2 * y) / height - (2 * dy) / height;
  // prettier-ignore
  const change = [
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, -0.5, 0,
    tx, ty, 0.5, 1,
  ];
  return multiply(change, usual);
}

/**
 * Where within the pixel to look for picture number `i`, from -0.5 to 0.5. The first is the
 * middle, and the rest fill the pixel evenly (Halton's sequence).
 */
export function jitter(i: number): readonly [number, number] {
  if (i === 0) return [0, 0];
  const at = (base: number) => {
    let [sum, part] = [0, 1];
    for (let n = i; n > 0; n = Math.floor(n / base)) sum += (part /= base) * (n % base);
    return sum - 0.5;
  };
  return [at(2), at(3)];
}

/** Cuts a picture into parts that overlap by `margin`, for effects that look beside a pixel. */
export function partsOf(
  of: { readonly width: number; readonly height: number },
  largest: number,
  margin: number,
): { readonly part: Part; readonly keep: Omit<Part, 'of'> }[] {
  if (of.width <= largest && of.height <= largest) {
    const whole = { x: 0, y: 0, ...of };
    return [{ part: { ...whole, of }, keep: whole }];
  }
  const step = largest - 2 * margin;
  const parts = [];
  for (let y = 0; y < of.height; y += step) {
    for (let x = 0; x < of.width; x += step) {
      const [left, top] = [Math.max(0, x - margin), Math.max(0, y - margin)];
      const right = Math.min(of.width, x + step + margin);
      const bottom = Math.min(of.height, y + step + margin);
      const keep = {
        x,
        y,
        width: Math.min(step, of.width - x),
        height: Math.min(step, of.height - y),
      };
      parts.push({
        part: { x: left, y: top, width: right - left, height: bottom - top, of },
        keep,
      });
    }
  }
  return parts;
}
