import { describe, expect, it } from 'vitest';
import { levelAt, readMaps } from '../../src/engine/molstar/structure/density';
import { computeMist, LOWEST, type MistCells } from '../../src/engine/molstar/structure/mist';
import { ATOM, mapOfAtom } from '../density-map';

const at = ({ cells, size }: MistCells, i: number, j: number, k: number) => {
  const index = 2 * (i + size[0] * (j + size[1] * k));
  return { height: cells[index]!, near: cells[index + 1]! };
};
const place = ({ toSpace: m }: MistCells, i: number, j: number, k: number) =>
  [0, 1, 2].map((axis) => m[axis]! * i + m[4 + axis]! * j + m[8 + axis]! * k + m[12 + axis]!);

/** Every sample, with how far from the atom it is. */
function* samples(mist: MistCells) {
  const [ni, nj, nk] = mist.size;
  for (let k = 0; k < nk; k++)
    for (let j = 0; j < nj; j++)
      for (let i = 0; i < ni; i++) {
        const [x, y, z] = place(mist, i, j, k);
        yield { ...at(mist, i, j, k), away: Math.hypot(x! - ATOM[0], y! - ATOM[1], z! - ATOM[2]) };
      }
}

describe('mist', () => {
  it.each([
    [0, 1, 2],
    [2, 0, 1],
    [1, 0, 2],
  ] as const)('is as high as the map, with axes %d %d %d', async (...order) => {
    const [map] = await readMaps(mapOfAtom(order));
    const mist = computeMist({ map: map!, level: levelAt(map!, 5), around: null, radius: 0 })!;
    let seen = 0;
    for (const { height, near, away } of samples(mist)) {
      const wanted = (Math.exp(-(away ** 2)) / 0.5 - LOWEST) / (mist.highest - LOWEST);
      expect(Math.abs(height / 255 - Math.max(0, Math.min(1, wanted)))).toBeLessThan(0.01);
      expect(near).toBe(255);
      seen++;
    }
    // Only a little more than what is above the level, not all of the box.
    expect(seen).toBeLessThan(400);
    const [x, y, z, radius] = mist.sphere;
    expect([x, y, z].map((value) => Math.round(value * 1e6) / 1e6)).toEqual([...ATOM]);
    expect(radius).toBeGreaterThan(0.5);
    expect(radius).toBeLessThan(0.9);
  });

  it('fades towards the radius', async () => {
    const [map] = await readMaps(mapOfAtom([0, 1, 2]));
    const around = Float32Array.from(ATOM);
    const mist = computeMist({ map: map!, level: levelAt(map!, 1), around, radius: 1.2 })!;
    for (const { near, away } of samples(mist)) {
      if (away >= 1.2) expect(near).toBe(0);
      else expect(Math.abs(near / 255 - Math.min(1, (1 - away / 1.2) * 2))).toBeLessThan(0.01);
    }
  });

  it('is there below the mean too, and nowhere if nothing reaches the level', async () => {
    const [map] = await readMaps(mapOfAtom([0, 1, 2]));
    const upside = { ...map!, values: map!.values.map((value) => -value) };
    const level = levelAt(map!, 5);
    const job = { around: null, radius: 0 };
    expect(computeMist({ map: upside, level: -level, ...job })).toEqual(
      computeMist({ map: map!, level, ...job }),
    );
    expect(computeMist({ map: map!, level: -level, ...job })).toBeNull();
    const elsewhere = Float32Array.from([50, 50, 50]);
    expect(computeMist({ map: map!, level, around: elsewhere, radius: 2 })).toBeNull();
  });
});
