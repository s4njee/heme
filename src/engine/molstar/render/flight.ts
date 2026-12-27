import { Mat4, Quat, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { CameraView, Vec3 as Triple } from '../../types';

/** Slow at both ends, so that the camera doesn't jerk. */
export const eased = (at: number): number => at * at * (3 - 2 * at);

const vector = (v: Triple) => Vec3.create(...v);
const triple = (v: Vec3): Triple => [v[0]!, v[1]!, v[2]!];
const mix = (a: number, b: number, at: number) => a + (b - a) * at;

/** `view` from further around the upright axis of the screen. The scene seems to turn. */
export function turned(view: CameraView, degrees: number): CameraView {
  const [target, up] = [vector(view.target), Vec3.normalize(Vec3(), vector(view.up))];
  const turn = Quat.setAxisAngle(Quat(), up, (-degrees * Math.PI) / 180);
  const back = Vec3.sub(Vec3(), vector(view.position), target);
  Vec3.transformQuat(back, back, turn);
  return { ...view, position: triple(Vec3.add(back, target, back)) };
}

/**
 * On the way from one view to another. The camera swings around what it looks at rather than
 * passing through it. `depth` is how far the planes have to be to cut nothing away.
 */
export function between(a: CameraView, b: CameraView, at: number, depth: number): CameraView {
  if (at <= 0) return a;
  if (at >= 1) return b;
  const turn = Quat.slerp(Quat(), attitude(a), attitude(b), at);
  const target = Vec3.lerp(Vec3(), vector(a.target), vector(b.target), at);
  const [first, last] = [distanceOf(a), distanceOf(b)];
  // By the same factor each time, which looks like the same speed.
  const distance = first > 0 && last > 0 ? first * (last / first) ** at : mix(first, last, at);
  const back = Vec3.transformQuat(Vec3(), Vec3.unitZ, turn);
  const position = Vec3.scaleAndAdd(Vec3(), target, back, distance);
  const [from, to] = [a.clipping ?? whole(depth), b.clipping ?? whole(depth)];
  return {
    position: triple(position),
    target: triple(target),
    up: triple(Vec3.transformQuat(Vec3(), Vec3.unitY, turn)),
    radius: mix(a.radius, b.radius, at),
    clipping:
      a.clipping || b.clipping
        ? { near: mix(from.near, to.near, at), far: mix(from.far, to.far, at) }
        : null,
  };
}

const whole = (depth: number) => ({ near: depth, far: depth });

const distanceOf = ({ position, target }: CameraView) =>
  Vec3.distance(vector(position), vector(target));

/** How the axes of the screen lie in the scene. */
function attitude({ position, target, up }: CameraView): Quat {
  const z = Vec3.normalize(Vec3(), Vec3.sub(Vec3(), vector(position), vector(target)));
  const x = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), vector(up), z));
  const y = Vec3.cross(Vec3(), z, x);
  const axes = Mat4.identity();
  [x, y, z].forEach((axis, column) => {
    for (let row = 0; row < 3; row++) Mat4.setValue(axes, row, column, axis[row]!);
  });
  return Quat.normalize(Quat(), Mat4.getRotation(Quat(), axes));
}
