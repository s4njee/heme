import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { type Model, Structure, StructureSymmetry } from 'molstar/lib/mol-model/structure';
import { Atoms } from './atoms';
import { positionsOf } from './geometry';

export interface Mate {
  /** Such as 2_655: the number of the operator, and the shifts along a, b and c from 555. */
  readonly name: string;
  readonly matrix: Mat4;
}

/**
 * The copies of `model` in its crystal with an atom within `distance` of `around`, nearest
 * neighbours first. `moved` says how the object lies compared to its file.
 */
export async function matesNear(
  model: Model,
  around: Atoms,
  distance: number,
  moved: Mat4 | null,
): Promise<Mate[]> {
  const whole = Structure.ofModel(model);
  const nearby = await StructureSymmetry.builderSymmetryMates(whole, distance).run();
  const back = moved ? Mat4.invert(Mat4(), moved)! : Mat4.identity();
  const { lookup3d } = Atoms.toStructure(around);
  const mates = new Map<string, Mate>();
  const [at, place] = [Vec3(), Vec3()];
  for (const unit of nearby.units) {
    const { operator } = unit.conformation;
    if (operator.isIdentity || mates.has(operator.name)) continue;
    for (let i = 0; i < unit.elements.length; i++) {
      unit.conformation.position(unit.elements[i]!, at);
      if (moved) Vec3.transformMat4(at, at, moved);
      if (!lookup3d.check(at[0]!, at[1]!, at[2]!, distance)) continue;
      mates.set(operator.name, { name: operator.name, matrix: Mat4.clone(operator.matrix) });
      break;
    }
  }
  const middle = Vec3.transformMat4(Vec3(), middleOf(positionsOf([around])), back);
  const center = middleOf(positionsOf([Atoms.all(whole)]));
  const farness = ({ matrix }: Mate) =>
    Vec3.distance(Vec3.transformMat4(place, center, matrix), middle);
  return [...mates.values()].sort((a, b) => farness(a) - farness(b));
}

function middleOf(positions: readonly number[]): Vec3 {
  const sum = Vec3();
  for (let i = 0; i < positions.length; i++) sum[i % 3]! += positions[i]!;
  return Vec3.scale(sum, sum, 3 / Math.max(3, positions.length));
}
