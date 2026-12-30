/**
 * An approximate electrostatic potential, from Coulomb's law alone.
 *
 * Only groups that are charged at pH 7 count, and water is a dielectric that grows with distance
 * (4r), as is usual for quick looks. Partial charges, and ions in the solvent, are left out. For
 * numbers to rely on, solve the Poisson-Boltzmann equation, for instance with APBS.
 */

export interface PotentialJob {
  /** Everything but the solvent, in ångströms. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly radius: Float32Array;
  /** Where the charges are: x, y, z and the charge itself for each. */
  readonly charges: Float32Array;
  /** Potentials are wanted for this many atoms: the first ones. */
  readonly wanted: number;
}

/** In kcal·Å/(mol·e²), over the 4 of the dielectric. */
export const COULOMB = 332.06 / 4;
/** Beyond this, a single charge adds less than 0.14. */
const REACH = 25;
/** Potentials are felt by something of this size that rolls over the surface. */
export const PROBE = 1.4;
/** For atoms inside, where a charge can be right next to the point. */
const CLOSEST = 2;
const DIRECTIONS = sphere(32);
/** The directions of an atom that nothing covers nearly cancel out, and none is better. */
const ALL_AROUND = 1;

/** In kcal/(mol·e): for each wanted atom, just outside where it meets the solvent. */
export function computePotential(job: PotentialJob): Float32Array<ArrayBuffer> {
  const { x, y, z, radius, charges, wanted } = job;
  let largest = 0;
  for (const r of radius) largest = Math.max(largest, r);
  const atoms = new Cells(x.length, (i) => [x[i]!, y[i]!, z[i]!], 2 * (largest + PROBE));
  const count = charges.length / 4;
  const at = (i: number): Point => [charges[i * 4]!, charges[i * 4 + 1]!, charges[i * 4 + 2]!];
  const sources = new Cells(count, at, REACH);
  const potentials = new Float32Array(wanted);

  for (let atom = 0; atom < wanted; atom++) {
    const middle: Point = [x[atom]!, y[atom]!, z[atom]!];
    const reach = radius[atom]! + PROBE;
    const near: number[] = [];
    atoms.forEachNear(middle, (other) => {
      const apart = Math.hypot(x[other]! - middle[0], y[other]! - middle[1], z[other]! - middle[2]);
      if (other !== atom && apart < reach + radius[other]! + PROBE) near.push(other);
    });
    // The middle of the part that touches the solvent.
    const out: [number, number, number] = [0, 0, 0];
    for (const [dx, dy, dz] of DIRECTIONS) {
      const [px, py, pz] = [middle[0] + dx * reach, middle[1] + dy * reach, middle[2] + dz * reach];
      const covered = near.some((other) => {
        const limit = radius[other]! + PROBE;
        const [ax, ay, az] = [px - x[other]!, py - y[other]!, pz - z[other]!];
        return ax * ax + ay * ay + az * az < limit * limit;
      });
      if (covered) continue;
      out[0] += dx;
      out[1] += dy;
      out[2] += dz;
    }
    const length = Math.hypot(...out);
    const point: Point =
      length > ALL_AROUND
        ? [
            middle[0] + (out[0] / length) * reach,
            middle[1] + (out[1] / length) * reach,
            middle[2] + (out[2] / length) * reach,
          ]
        : middle;
    let sum = 0;
    sources.forEachNear(point, (i) => {
      const [cx, cy, cz] = at(i);
      const squared = (cx - point[0]) ** 2 + (cy - point[1]) ** 2 + (cz - point[2]) ** 2;
      if (squared > REACH * REACH) return;
      sum += charges[i * 4 + 3]! / Math.max(squared, CLOSEST * CLOSEST);
    });
    potentials[atom] = COULOMB * sum;
  }
  return potentials;
}

export type Point = readonly [number, number, number];

/** Finds points near another without looking at all of them. */
export class Cells {
  private readonly cells = new Map<number, number[]>();

  constructor(
    count: number,
    at: (i: number) => Point,
    private readonly size: number,
  ) {
    for (let i = 0; i < count; i++) {
      const [x, y, z] = at(i);
      const key = this.key(this.index(x), this.index(y), this.index(z));
      const cell = this.cells.get(key);
      if (cell) cell.push(i);
      else this.cells.set(key, [i]);
    }
  }

  forEachNear([x, y, z]: Point, visit: (i: number) => void): void {
    const [cx, cy, cz] = [this.index(x), this.index(y), this.index(z)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          this.cells.get(this.key(cx + dx, cy + dy, cz + dz))?.forEach(visit);
        }
      }
    }
  }

  private index(value: number): number {
    return Math.floor(value / this.size) + 0x8000;
  }

  private key(x: number, y: number, z: number): number {
    return (x * 0x10000 + y) * 0x10000 + z;
  }
}

/** Evenly spread directions. */
export function sphere(count: number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const height = 1 - (2 * i + 1) / count;
    const across = Math.sqrt(1 - height * height);
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    return [across * Math.cos(angle), across * Math.sin(angle), height];
  });
}
