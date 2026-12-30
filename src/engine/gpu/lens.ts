import { type Matrix, multiply } from './matrix';
import type { Eye } from './drawable';

/** An opening that light comes through, like a camera's. Only one distance is sharp. */
export interface Lens {
  /** From the eye to what is sharp, in ångströms. */
  readonly distance: number;
  /** Of the opening, in ångströms. */
  readonly radius: number;
}

/** Each picture of a view with a lens looks through another place, so it takes more of them. */
export const LENS_PICTURES = 64;

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Where in the opening picture number `i` of `count` looks through, within a circle around 0. They
 * go outwards from the middle. What is left between them is blurred over in the picture itself, as
 * far as `rest`, so that each picture looks finished: the first is all blur, for while things move.
 */
export function placeInLens(i: number, count: number) {
  if (i === 0) return { x: 0, y: 0, rest: 1 };
  const out = Math.sqrt((i + 0.5) / count);
  return {
    x: out * Math.cos(i * GOLDEN),
    y: out * Math.sin(i * GOLDEN),
    rest: Math.max(1 - out, Math.min(1, 1.5 / Math.sqrt(count))),
  };
}

/** The camera moved to a place in the opening, in ångströms, with what is sharp staying put. */
export function throughLens(eye: Eye, { distance }: Lens, x: number, y: number): Eye {
  if (eye.orthographic) {
    // There is no eye to move, so the scene turns around the middle of what is sharp instead.
    const [a, b] = [Math.atan(x / distance), Math.atan(y / distance)];
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    // prettier-ignore
    const turn = [
      ca, sa * sb, -sa * cb, 0,
      0, cb, sb, 0,
      sa, -ca * sb, ca * cb, 0,
      0, 0, 0, 1,
    ];
    const away = moved(0, 0, -distance);
    const back = moved(0, 0, distance);
    return { ...eye, view: multiply(away, multiply(turn, multiply(back, eye.view))) };
  }
  const projection = Float64Array.from(eye.projection);
  projection[8]! -= (projection[0]! * x) / distance;
  projection[9]! -= (projection[5]! * y) / distance;
  return { ...eye, view: multiply(moved(-x, -y, 0), eye.view), projection };
}

/** What the blur in a picture needs: how far away is sharp, how fast it blurs, and the most it can. */
export function blurOf(
  { lens, orthographic, near, far }: Eye,
  /** How many pixels a slope of 1 goes across the picture. */
  scale: number,
  rest: number,
  most: number,
): readonly [number, number, number] {
  if (!lens) return [0, 0, 0];
  const speed = (scale * lens.radius * rest) / lens.distance;
  const at = (depth: number) =>
    (speed * Math.abs(depth - lens.distance)) / (orthographic ? 1 : depth);
  return [lens.distance, speed, Math.min(most, Math.max(at(near), at(far)))];
}

// prettier-ignore
const moved = (x: number, y: number, z: number): Matrix =>
  Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1);
