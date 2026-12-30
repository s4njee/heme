import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Frames } from '../../../gpu/glide';
import { WORDS, type Kind } from '../../../gpu/drawable';
import { type Point, superpose } from '../../structure/superposition';
import { foldNormal, unfoldNormal } from './normals';

/** What shapes follow: atoms that go together, and where they are in each state. */
export interface Leaders {
  /** x, y and z of each atom, state by state. */
  readonly places: readonly Float32Array[];
  /** Atoms that turn together, as those of a chain do. */
  readonly parts: readonly (readonly number[])[];
}

/** Each corner goes along with this many atoms near it. */
const NEAREST = 4;
/**
 * How much farther atoms count, in square ångströms. A surface goes along with all that are under it,
 * and the end of a stick with the atom that it is at.
 */
const SOFT = 0.1;
const SHARP = 0.001;
/** The size of the boxes that atoms are sorted into, in ångströms. */
const BOX = 4;
/** How many states to keep, as making one takes a moment and they all take much memory. */
const KEPT = 3;

const ENDS: Readonly<Record<Kind, readonly number[]>> = {
  spheres: [0],
  cylinders: [0, 3],
  mesh: [0],
  lines: [0, 3],
  points: [0],
  text: [0],
};

/**
 * A surface has other corners in each state, so there is nothing between two of them. Let the one
 * that is there follow the atoms under it instead.
 */
export class Following implements Frames {
  readonly count: number;
  private readonly made = new Map<number, Float32Array>();
  private readonly turns = new Map<number, readonly Mat4[]>();
  private readonly near: Int32Array;
  private readonly weights: Float32Array;
  private readonly partOf: Int32Array;

  constructor(
    private readonly kind: Kind,
    private readonly shape: Float32Array,
    private readonly leaders: Leaders,
    /** The state that `shape` was made in, from 0. */
    private readonly home: number,
  ) {
    this.count = leaders.places.length;
    const ends = ENDS[kind];
    const corners = (shape.length / WORDS[kind]) * ends.length;
    this.near = new Int32Array(corners * NEAREST).fill(-1);
    this.weights = new Float32Array(corners * NEAREST);
    this.partOf = new Int32Array(leaders.places[0]!.length / 3);
    leaders.parts.forEach((atoms, part) => atoms.forEach((atom) => (this.partOf[atom] = part)));
    this.findNearest(ends);
  }

  at(index: number): Float32Array {
    if (index === this.home) return this.shape;
    const known = this.made.get(index);
    const made = known ?? this.make(index);
    // The one used last goes to the end, and the one at the front goes.
    this.made.delete(index);
    this.made.set(index, made);
    for (const old of this.made.keys()) {
      if (this.made.size <= KEPT) break;
      this.made.delete(old);
    }
    return made;
  }

  private findNearest(ends: readonly number[]): void {
    const { shape, near, weights } = this;
    const atoms = this.leaders.places[this.home]!;
    const boxes = new Map<string, number[]>();
    const boxOf = (x: number) => Math.floor(x / BOX);
    for (const part of this.leaders.parts) {
      for (const atom of part) {
        const [x, y, z] = [atoms[3 * atom]!, atoms[3 * atom + 1]!, atoms[3 * atom + 2]!];
        const key = `${boxOf(x)},${boxOf(y)},${boxOf(z)}`;
        const box = boxes.get(key);
        if (box) box.push(atom);
        else boxes.set(key, [atom]);
      }
    }
    // Corners come close to each other one after another, so most look around in the same place.
    let last = '';
    let around: number[] = [];
    const words = WORDS[this.kind];
    const sharpness = this.kind === 'mesh' ? SOFT : SHARP;
    let corner = 0;
    for (let at = 0; at < shape.length; at += words) {
      for (const end of ends) {
        const [x, y, z] = [shape[at + end]!, shape[at + end + 1]!, shape[at + end + 2]!];
        const [i, j, k] = [boxOf(x), boxOf(y), boxOf(z)];
        const key = `${i},${j},${k}`;
        if (key !== last) {
          last = key;
          around = [];
          for (let a = -1; a <= 1; a++) {
            for (let b = -1; b <= 1; b++) {
              for (let c = -1; c <= 1; c++) {
                around.push(...(boxes.get(`${i + a},${j + b},${k + c}`) ?? []));
              }
            }
          }
        }
        const first = corner * NEAREST;
        for (const atom of around) {
          const distance =
            (atoms[3 * atom]! - x) ** 2 +
            (atoms[3 * atom + 1]! - y) ** 2 +
            (atoms[3 * atom + 2]! - z) ** 2;
          const weight = 1 / (distance + sharpness);
          let slot = first + NEAREST;
          while (slot > first && weights[slot - 1]! < weight) slot--;
          if (slot === first + NEAREST) continue;
          near.copyWithin(slot + 1, slot, first + NEAREST - 1);
          weights.copyWithin(slot + 1, slot, first + NEAREST - 1);
          near[slot] = atom;
          weights[slot] = weight;
        }
        corner++;
      }
    }
  }

  /** How each part has turned since the state that the shape was made in. */
  private turnsTo(index: number): readonly Mat4[] {
    const known = this.turns.get(index);
    if (known) return known;
    const { places, parts } = this.leaders;
    const point = (state: number, atom: number): Point => {
      const place = places[state]!;
      return [place[3 * atom]!, place[3 * atom + 1]!, place[3 * atom + 2]!];
    };
    const turns = parts.map((atoms) => {
      const step = Math.max(1, Math.floor(atoms.length / 300));
      const some = atoms.filter((_, i) => i % step === 0);
      if (some.length < 4) return Mat4.identity();
      return superpose(some.map((atom) => [point(this.home, atom), point(index, atom)])).bTransform;
    });
    this.turns.set(index, turns);
    return turns;
  }

  private make(index: number): Float32Array {
    const { shape, kind, near, weights, partOf } = this;
    const [from, to] = [this.leaders.places[this.home]!, this.leaders.places[index]!];
    const turns = this.turnsTo(index);
    const out = shape.slice();
    const whole = new Uint32Array(out.buffer);
    const words = WORDS[kind];
    const [offset, turned, normal] = [Vec3(), Vec3(), Vec3()];
    let corner = 0;
    for (let at = 0; at < shape.length; at += words) {
      for (const end of ENDS[kind]) {
        const first = corner++ * NEAREST;
        let [x, y, z, sum] = [0, 0, 0, 0];
        for (let slot = first; slot < first + NEAREST && near[slot]! >= 0; slot++) {
          const atom = 3 * near[slot]!;
          const weight = weights[slot]!;
          const turn = turns[partOf[near[slot]!]!]!;
          Vec3.set(
            offset,
            shape[at + end]! - from[atom]!,
            shape[at + end + 1]! - from[atom + 1]!,
            shape[at + end + 2]! - from[atom + 2]!,
          );
          turnBy(turned, offset, turn);
          x += weight * (to[atom]! + turned[0]!);
          y += weight * (to[atom + 1]! + turned[1]!);
          z += weight * (to[atom + 2]! + turned[2]!);
          sum += weight;
        }
        if (sum === 0) continue;
        out[at + end] = x / sum;
        out[at + end + 1] = y / sum;
        out[at + end + 2] = z / sum;
        if (kind !== 'mesh') continue;
        const [u, v, w] = unfoldNormal(whole[at + 4]!);
        Vec3.set(normal, u, v, w);
        turnBy(normal, normal, turns[partOf[near[first]!]!]!);
        whole[at + 4] = foldNormal(normal[0]!, normal[1]!, normal[2]!);
      }
    }
    return out;
  }
}

function turnBy(out: Vec3, [x, y, z]: Vec3, matrix: Mat4): void {
  for (let row = 0; row < 3; row++) {
    out[row] = matrix[row]! * x! + matrix[row + 4]! * y! + matrix[row + 8]! * z!;
  }
}
