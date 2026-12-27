import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Model } from 'molstar/lib/mol-model/structure';
import type { Trajectory } from 'molstar/lib/mol-model/structure/trajectory';
import { type RuntimeContext, Task } from 'molstar/lib/mol-task';
import { EngineError, type EnsembleFit } from '../../types';
import { matchAtoms } from './carry-over';
import { type Point, superpose } from './superposition';

/** How states lie compared to the file, by their numbers. Those that lie as in it aren't there. */
export type Poses = ReadonlyMap<number, Mat4>;

export async function framesOf(ctx: RuntimeContext, trajectory: Trajectory): Promise<Model[]> {
  const frames: Model[] = [];
  for (let i = 0; i < trajectory.frameCount; i++) {
    const frame = trajectory.getFrameAtIndex(i);
    frames.push(Task.is(frame) ? await frame.runInContext(ctx) : frame);
  }
  return frames;
}

/** Where atoms of the model `from` are in each state. Atoms that a state lacks are left out. */
function placesIn(frames: readonly Model[], from: Model, atoms: readonly number[]) {
  const all = frames.map((frame) => {
    const matches = matchAtoms(from, frame);
    if (!matches) {
      throw new EngineError(
        'cannot-align',
        'Its states are different molecules, so they can’t be laid over each other.',
      );
    }
    const there = new Map<number, number>();
    matches.forEach((old, atom) => {
      if (old >= 0) there.set(old, atom);
    });
    const { x, y, z } = frame.atomicConformation;
    return atoms.map((atom): Point | null => {
      const at = there.get(atom);
      return at === undefined ? null : [x[at]!, y[at]!, z[at]!];
    });
  });
  const everywhere = atoms.map((_, i) => all.every((points) => points[i]));
  return { points: all, everywhere };
}

/** Fit every state on the state `reference`, which counts from 1, by some atoms. */
export function fitFrames(
  frames: readonly Model[],
  from: Model,
  atoms: readonly number[],
  reference: number,
): { poses: Poses; fit: EnsembleFit } {
  const { points, everywhere } = placesIn(frames, from, atoms);
  const known = points.map((state) => state.filter((_, i) => everywhere[i]) as Point[]);
  const still = known[reference - 1]!;
  const poses = new Map<number, Mat4>();
  const rmsds = known.map((state, i) => {
    if (i === reference - 1) return 0;
    const { bTransform, rmsd } = superpose(state.map((point, at) => [point, still[at]!]));
    poses.set(i + 1, bTransform);
    return rmsd;
  });
  return { poses, fit: { atoms: still.length, reference, rmsds } };
}

/** How far each atom strays from its mean place, or NaN where a state lacks it. */
export function fluctuationsIn(
  frames: readonly Model[],
  poses: Poses | undefined,
  from: Model,
  atoms: readonly number[],
): number[] {
  const { points, everywhere } = placesIn(frames, from, atoms);
  const moved = points.map((state, i) => {
    const pose = poses?.get(i + 1);
    return state.map((point) => {
      const at = point ? Vec3.create(...point) : Vec3();
      return pose ? Vec3.transformMat4(at, at, pose) : at;
    });
  });
  return atoms.map((_, i) => {
    if (!everywhere[i]) return NaN;
    const mean = Vec3();
    for (const state of moved) Vec3.add(mean, mean, state[i]!);
    Vec3.scale(mean, mean, 1 / moved.length);
    const squares = moved.reduce((sum, state) => sum + Vec3.squaredDistance(state[i]!, mean), 0);
    return Math.sqrt(squares / moved.length);
  });
}

/** What moves an object, once its state lies as `pose` has it. */
export function composed(matrix: Mat4 | null, pose: Mat4 | undefined): Mat4 | null {
  if (!pose) return matrix;
  return matrix ? Mat4.mul(Mat4(), matrix, pose) : pose;
}
