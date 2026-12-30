import { describe, expect, it } from 'vitest';
import { describeCharges, joinCharges } from '../../src/engine/molstar/structure/charges';
import {
  computeFieldLines,
  FIELD_NUMBERS,
  type FieldJob,
  type FieldLines,
} from '../../src/engine/molstar/structure/field-lines';
import { loadFixture } from './load-fixture';

/** Atoms with these charges, and nothing else. */
function atomsAt(...atoms: [x: number, y: number, z: number, charge: number][]): FieldJob {
  const column = (axis: number) => Float32Array.from(atoms, (atom) => atom[axis]!);
  return {
    x: column(0),
    y: column(1),
    z: column(2),
    radius: new Float32Array(atoms.length).fill(1.7),
    charges: Float32Array.from(atoms.filter(([, , , charge]) => charge !== 0).flat()),
    near: null,
  };
}

/** The points of each line, as objects. */
function linesOf({ points, lines }: FieldLines) {
  const all = Array.from({ length: points.length / FIELD_NUMBERS }, (_, i) => {
    const [x, y, z, line, potential, come, strong, shown] = points.subarray(
      i * FIELD_NUMBERS,
      (i + 1) * FIELD_NUMBERS,
    ) as unknown as number[];
    return {
      x: x!,
      y: y!,
      z: z!,
      line,
      potential: potential!,
      come: come!,
      strong: strong!,
      shown,
    };
  });
  return Array.from({ length: lines }, (_, line) => all.filter((point) => point.line === line));
}

describe('field lines', () => {
  it('go from a positive charge to a negative one', () => {
    const found = computeFieldLines(atomsAt([-6, 0, 0, 1], [6, 0, 0, -1]))!;
    const lines = linesOf(found);
    expect(lines.length).toBeGreaterThan(5);
    const joined = lines.filter((line) => line.at(0)!.shown === 1 && line.at(-1)!.shown === 1);
    expect(joined.length).toBeGreaterThan(3);
    for (const line of joined) {
      const [first, last] = [line[0]!, line.at(-1)!];
      expect(Math.hypot(first.x + 6, first.y, first.z)).toBeLessThan(3);
      expect(Math.hypot(last.x - 6, last.y, last.z)).toBeLessThan(3);
      expect(first.potential).toBeGreaterThan(0.5);
      expect(last.potential).toBeLessThan(-0.5);
      // The two halves are mirror images, so the potential is zero in between.
      for (const { x, potential } of line) {
        if (Math.abs(x) > 1) expect(Math.sign(potential)).toBe(-Math.sign(x));
      }
    }
  });

  it('have sparks that only ever go on', () => {
    for (const line of linesOf(computeFieldLines(atomsAt([-6, 0, 0, 1], [6, 0, 0, -1]))!)) {
      line.slice(1).forEach(({ come }, i) => expect(come).toBeGreaterThan(line[i]!.come));
    }
  });

  it('fade in the open where nothing takes them', () => {
    const lines = linesOf(computeFieldLines(atomsAt([0, 0, 0, 1]))!);
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) {
      const [first, last] = [line[0]!, line.at(-1)!];
      expect(first.shown).toBe(1);
      expect(last.shown).toBe(0);
      expect(Math.hypot(last.x, last.y, last.z)).toBeGreaterThan(8);
    }
  });

  it('join the charges of several molecules', () => {
    const [plus, minus] = [atomsAt([-6, 0, 0, 1]), atomsAt([6, 0, 0, -1])];
    const joined = joinCharges([plus, minus].map((one) => ({ ...one, wanted: 1 })));
    const both = computeFieldLines({ ...joined, near: null })!;
    expect(both).toEqual(computeFieldLines(atomsAt([-6, 0, 0, 1], [6, 0, 0, -1])));
  });

  it('need charges', () => {
    expect(computeFieldLines(atomsAt([0, 0, 0, 0]))).toBeNull();
  });

  it('are spread over a protein, and begin near what is named', async () => {
    const structure = await loadFixture('4hhb');
    const { job } = describeCharges(structure);
    const all = computeFieldLines({ ...job, near: null })!;
    expect(all.lines).toBeGreaterThan(80);
    expect(all.points.every(Number.isFinite)).toBe(true);
    const [x, y, z] = [job.x[0]!, job.y[0]!, job.z[0]!];
    const some = computeFieldLines({ ...job, near: Float32Array.of(x, y, z) })!;
    expect(some.lines).toBeLessThan(all.lines);
    for (const line of linesOf(some)) {
      const nearest = Math.min(...line.map((at) => Math.hypot(at.x - x, at.y - y, at.z - z)));
      expect(nearest).toBeLessThan(14.6);
    }
  });
});
