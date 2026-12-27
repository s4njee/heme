import { describe, expect, it } from 'vitest';
import {
  computeSurface,
  HIDDEN,
  type SurfaceJob,
  type SurfacePart,
  type SurfaceResult,
} from '../../src/engine/molstar/render/surface/compute';
import { getPhysicalRadius } from 'molstar/lib/mol-theme/size/physical';
import { loadFixture } from './load-fixture';

const usual = { look: 'solid', shape: 'excluded', probe: 1.4 } as const;

function part(atoms: readonly (readonly [number, number, number, number, number])[]): SurfacePart {
  const column = (i: number) => Float32Array.from(atoms, (atom) => atom[i]!);
  return { x: column(0), y: column(1), z: column(2), radius: column(3), id: column(4) };
}

/** Crambin, with only some of its atoms shown. */
async function crambin(isShown: (atom: number) => boolean = () => true): Promise<SurfacePart> {
  const structure = await loadFixture('1crn');
  const unit = structure.units[0]!;
  const { x, y, z } = unit.model.atomicConformation;
  return part(
    Array.from(unit.elements as ArrayLike<number>, (atom) => [
      x[atom]!,
      y[atom]!,
      z[atom]!,
      getPhysicalRadius(unit, atom as never),
      isShown(atom) ? atom : HIDDEN,
    ]),
  );
}

const run = (parts: SurfacePart[], job: Partial<SurfaceJob> = {}) =>
  computeSurface({ ...usual, ...job, parts });

function areaOf({ points, triangles }: SurfaceResult): number {
  let area = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => points.subarray(triangles[i + k]! * 3)) as [
      Float32Array,
      Float32Array,
      Float32Array,
    ];
    const u = [0, 1, 2].map((k) => b[k]! - a[k]!) as [number, number, number];
    const v = [0, 1, 2].map((k) => c[k]! - a[k]!) as [number, number, number];
    area +=
      Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) /
      2;
  }
  return area;
}

/** How many sides of triangles have no triangle on the other side: none, if it is watertight. */
function openEdges({ triangles }: SurfaceResult): number {
  const sides = new Map<string, number>();
  for (let i = 0; i < triangles.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [triangles[i + k]!, triangles[i + ((k + 1) % 3)]!];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      sides.set(key, (sides.get(key) ?? 0) + 1);
    }
  }
  return [...sides.values()].filter((count) => count === 1).length;
}

describe('computeSurface', () => {
  const atom = part([[5, -3, 2, 1.7, 7]]);

  it.each([
    ['excluded', 1.7],
    ['accessible', 3.1],
  ] as const)('puts the %s surface of an atom %d Å from its middle', async (shape, radius) => {
    const surface = await run([atom], { shape });
    expect(areaOf(surface) / (4 * Math.PI * radius ** 2)).toBeCloseTo(1, 1);
    for (let i = 0; i < surface.points.length; i += 3) {
      const [x, y, z] = surface.points.subarray(i, i + 3) as unknown as [number, number, number];
      expect(Math.abs(Math.hypot(x - 5, y + 3, z - 2) - radius)).toBeLessThan(0.15);
    }
    expect(new Set(surface.ids)).toEqual(new Set([7]));
  });

  it.each(['excluded', 'accessible', 'gaussian'] as const)(
    'wraps a protein in a closed %s surface, each point of which has an atom',
    async (shape) => {
      const surface = await run([await crambin()], { shape });
      expect(surface.triangles.length).toBeGreaterThan(10_000);
      expect(openEdges(surface)).toBe(0);
      expect(surface.ids.every((id) => id >= 0 && id < 327)).toBe(true);
      expect(surface.normals).toHaveLength(surface.points.length);
    },
  );

  it('agrees with the published accessible area of crambin', async () => {
    // About 3,000 square ångströms, by every common program.
    const area = areaOf(await run([await crambin()], { shape: 'accessible' }));
    expect(area).toBeGreaterThan(2800);
    expect(area).toBeLessThan(3300);
  });

  it('leaves the surface of part of a protein open where the rest goes on', async () => {
    const whole = await run([await crambin()]);
    const half = await run([await crambin((atom) => atom < 160)]);
    const rest = await run([await crambin((atom) => atom >= 160)]);
    expect(half.ids.every((id) => id >= 0 && id < 160)).toBe(true);
    expect(openEdges(half)).toBeGreaterThan(20);
    const [all, a, b] = [areaOf(whole), areaOf(half), areaOf(rest)];
    expect((a + b) / all).toBeGreaterThan(0.85);
    expect((a + b) / all).toBeLessThan(1.05);
  });

  it('draws a mesh whose lines lie on the same surface', async () => {
    const { points, ends, ids } = await run([atom], { look: 'mesh' });
    expect(ids.length).toBeGreaterThan(50);
    expect(ends).toHaveLength(points.length);
    for (const end of [points, ends]) {
      for (let i = 0; i < end.length; i += 3) {
        const far = Math.hypot(end[i]! - 5, end[i + 1]! + 3, end[i + 2]! - 2);
        expect(Math.abs(far - 1.7)).toBeLessThan(0.4);
      }
    }
  });

  it('puts dots where no other atom covers them', async () => {
    const pair = part([
      [0, 0, 0, 1.7, 0],
      [1.5, 0, 0, 1.7, 1],
      [30, 0, 0, 1.7, HIDDEN],
    ]);
    const { points, ids } = await run([pair], { look: 'dots' });
    expect(new Set(ids)).toEqual(new Set([0, 1]));
    ids.forEach((id, i) => {
      const [x, y, z] = points.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
      expect(Math.hypot(x - id * 1.5, y, z)).toBeCloseTo(1.7, 4);
      expect(Math.hypot(x - (1 - id) * 1.5, y, z)).toBeGreaterThanOrEqual(1.7);
    });
  });

  it('numbers the corners of separate parts one after the other', async () => {
    const other = part([[20, 0, 0, 1.5, 9]]);
    const both = await run([atom, other]);
    expect(new Set(both.ids)).toEqual(new Set([7, 9]));
    expect(openEdges(both)).toBe(0);
    expect(Math.max(...both.triangles)).toBe(both.ids.length - 1);
  });
});
