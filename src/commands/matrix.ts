import type { CameraView, Vec3, ViewOptions } from '../engine';
import { NARROWEST, WIDEST } from './settings';
import { CommandError } from './types';

export type Lens = Pick<ViewOptions, 'projection' | 'fieldOfView'>;

/*
 * PyMOL's 18 numbers: the rotation from the scene to the camera, column by column (0–8); what the
 * scene turns around, as the camera sees it (9–11) and in the scene (12–14); how far the near and
 * far planes are from the camera (15, 16); and the field of view, which is negative for
 * perspective (17).
 */

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const plus = (a: Vec3, b: Vec3, by = 1): Vec3 => [
  a[0] + b[0] * by,
  a[1] + b[1] * by,
  a[2] + b[2] * by,
];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** `depth` is how far the scene reaches from its middle, for when nothing is cut away. */
export function toNumbers(view: CameraView, lens: Lens, depth: number): number[] {
  const back = minus(view.position, view.target);
  const distance = Math.hypot(...back);
  const z = unit(back);
  const x = unit(cross(view.up, z));
  const y = cross(z, x);
  const { near, far } = view.clipping ?? { near: depth, far: depth };
  const columns = [0, 1, 2].flatMap((i) => [x[i]!, y[i]!, z[i]!]);
  const fov = lens.projection === 'orthographic' ? lens.fieldOfView : -lens.fieldOfView;
  return [...columns, 0, 0, -distance, ...view.target, distance - near, distance + far, fov];
}

export function fromNumbers(numbers: readonly number[]): { view: CameraView; lens: Lens } {
  if (numbers.length !== 18 || !numbers.every(Number.isFinite)) {
    throw new CommandError('A view is 18 numbers in brackets, as get_view gives them.');
  }
  const row = (i: number): Vec3 => [numbers[i]!, numbers[i + 3]!, numbers[i + 6]!];
  const [x, y, z] = [row(0), row(1), row(2)];
  const isRotation = [x, y, z].every((axis) => Math.abs(Math.hypot(...axis) - 1) < 0.01);
  const [sideways, upwards, away] = numbers.slice(9, 12) as [number, number, number];
  if (!isRotation || away >= 0) {
    throw new CommandError('Those numbers aren’t a view: the first nine have to be a rotation.');
  }
  const distance = -away;
  const origin = numbers.slice(12, 15) as unknown as Vec3;
  // The camera looks straight ahead, which can be past what PyMOL turns around.
  const target = plus(plus(origin, x, -sideways), y, -upwards);
  const [front, rear, fov] = numbers.slice(15) as [number, number, number];
  // Old versions of PyMOL have 0 or 1 there.
  const degrees = Math.abs(fov) > 1 ? Math.abs(fov) : 20;
  const fieldOfView = Math.min(WIDEST, Math.max(NARROWEST, degrees));
  // Heme can't go as narrow as PyMOL, so it moves closer for things to have the same size.
  const tangent = (angle: number) => Math.tan((angle * Math.PI) / 360);
  const closer = (distance * tangent(degrees)) / tangent(fieldOfView);
  return {
    view: {
      position: plus(target, z, closer),
      target,
      up: y,
      radius: closer * tangent(fieldOfView),
      clipping: { near: distance - front, far: rear - distance },
    },
    lens: { projection: fov > 0 ? 'orthographic' : 'perspective', fieldOfView },
  };
}

/** As PyMOL prints it, to paste into a script. */
export function formatView(numbers: readonly number[]): string {
  const lines: string[] = [];
  for (let i = 0; i < numbers.length; i += 3) {
    const some = numbers.slice(i, i + 3).map((one) => {
      // Not -0.000000000.
      const text = one.toFixed(i < 9 ? 9 : 3);
      return (Number(text) === 0 ? text.replace('-', '') : text).padStart(13);
    });
    lines.push(`  ${some.join(',')}`);
  }
  return `set_view (\\\n${lines.join(',\\\n')} )`;
}
