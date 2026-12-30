import { describe, expect, it } from 'vitest';
import { StructureElement, StructureProperties as Props } from 'molstar/lib/mol-model/structure';
import {
  computeHollows,
  type HollowJob,
  type Hollows,
} from '../../src/engine/molstar/structure/hollows';
import { NARROW, WIDE } from '../../src/engine/hollows';
import { wallsOf } from '../../src/engine/molstar/structure/walls';
import { Atoms, classifyAtoms } from '../../src/engine/molstar/structure/atoms';
import { loadFixture } from './load-fixture';

/** Walls of atoms that are 1.2 Å apart, wherever `isWall` says. */
function walls(half: number, isWall: (x: number, y: number, z: number) => boolean): HollowJob {
  const positions: number[] = [];
  for (let x = -half; x <= half; x += 1.2)
    for (let y = -half; y <= half; y += 1.2)
      for (let z = -half; z <= half; z += 1.2) if (isWall(x, y, z)) positions.push(x, y, z);
  const radii = new Float32Array(positions.length / 3).fill(1.7);
  return { positions: Float32Array.from(positions), radii, near: null, width: 16 };
}

/** Every sample that holds something: where it is, how much there is, and how wide it is there. */
function filled({ cells, size, toSpace: m }: Hollows) {
  const all: { x: number; y: number; z: number; amount: number; width: number }[] = [];
  for (let k = 0, at = 0; k < size[2]; k++)
    for (let j = 0; j < size[1]; j++)
      for (let i = 0; i < size[0]; i++, at += 2) {
        const [amount, share] = [cells[at]! / 255, cells[at + 1]! / 255];
        if (amount < 0.3) continue;
        const [x, y, z] = [m[0]! * i + m[12]!, m[5]! * j + m[13]!, m[10]! * k + m[14]!];
        all.push({ x, y, z, amount, width: NARROW + share * (WIDE - NARROW) });
      }
  return all;
}

describe('hollows', () => {
  it('are closed cavities, as large and as wide as they are', () => {
    // The walls begin 1.7 Å before their atoms do.
    const found = computeHollows(walls(12, (x, y, z) => Math.hypot(x, y, z) > 6.2))!;
    expect(found.volumes).toHaveLength(1);
    const room = (4 / 3) * Math.PI * 4.6 ** 3;
    expect(found.volumes[0]! / room).toBeGreaterThan(0.8);
    expect(found.volumes[0]! / room).toBeLessThan(1.3);
    const samples = filled(found);
    expect(Math.max(...samples.map(({ x, y, z }) => Math.hypot(x, y, z)))).toBeLessThan(6);
    const middle = samples.filter(({ x, y, z }) => Math.hypot(x, y, z) < 1);
    for (const { width } of middle) expect(Math.abs(width - 9.4)).toBeLessThan(1.6);
  });

  it('go through a channel, and end where it does', () => {
    const wide = (z: number) => (Math.abs(z) < 3 ? 3.6 : 6);
    const found = computeHollows(walls(14, (x, y, z) => Math.hypot(x, y) > wide(z)))!;
    const samples = filled(found);
    const ends = samples.map(({ z }) => z);
    expect(Math.min(...ends)).toBeLessThan(-8);
    expect(Math.max(...ends)).toBeGreaterThan(8);
    expect(Math.max(...ends)).toBeLessThan(16);
    const mean = (all: typeof samples) => all.reduce((sum, one) => sum + one.width, 0) / all.length;
    const neck = mean(samples.filter(({ z }) => Math.abs(z) < 1));
    expect(neck).toBeLessThan(mean(samples.filter(({ z }) => Math.abs(z) > 6)) - 2);
  });

  it('aren’t found in what is solid, or outside', () => {
    expect(computeHollows(walls(8, () => true))).toBeNull();
    expect(computeHollows({ ...walls(8, () => false) })).toBeNull();
  });

  it('are shown near what is named only', () => {
    const job = walls(14, (x, y, z) => Math.hypot(x, y, Math.abs(z) - 8) > 5);
    expect(computeHollows(job)!.volumes).toHaveLength(2);
    const one = computeHollows({ ...job, near: Float32Array.of(0, 0, 8) })!;
    expect(one.volumes).toHaveLength(1);
    for (const { z } of filled(one)) expect(z).toBeGreaterThan(0);
    expect(computeHollows({ ...job, near: Float32Array.of(0, 0, 60) })).toBeNull();
  });

  it('hold the hemes of haemoglobin', async () => {
    const structure = await loadFixture('4hhb');
    const { polymer, ligand } = classifyAtoms(structure);
    const found = computeHollows({
      ...wallsOf([polymer]),
      near: null,
      width: 16,
    })!;
    // The space between the four chains, with the pockets that open into it.
    expect(found.volumes[0]).toBeGreaterThan(4000);
    const samples = filled(found);
    let [inside, count] = [0, 0];
    Atoms.forEachLocation(ligand, (location: StructureElement.Location) => {
      if (Props.atom.label_comp_id(location) !== 'HEM') return;
      const [x, y, z] = [Props.atom.x(location), Props.atom.y(location), Props.atom.z(location)];
      count++;
      if (samples.some((at) => Math.hypot(at.x - x, at.y - y, at.z - z) < 1.2)) inside++;
    });
    expect(inside / count).toBeGreaterThan(0.7);
  });
});
