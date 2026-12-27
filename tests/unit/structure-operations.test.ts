import { trajectoryFromPDB } from 'molstar/lib/mol-model-formats/structure/pdb';
import { parsePDB } from 'molstar/lib/mol-io/reader/pdb/parser';
import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { AtomGeometry } from 'molstar/lib/mol-model-props/computed/chemistry/geometry';
import { Structure } from 'molstar/lib/mol-model/structure';
import { Task } from 'molstar/lib/mol-task';
import { beforeAll, describe, expect, it } from 'vitest';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { exportAtoms } from '../../src/engine/molstar/structure/export';
import {
  canHydrogenate,
  directionsFor,
  hydrogenate,
} from '../../src/engine/molstar/structure/hydrogens';
import {
  compareAtoms,
  fitBySequence,
  fitByStructure,
} from '../../src/engine/molstar/structure/superposition';
import { sequencesOf } from '../../src/engine/molstar/structure/sequence';
import { matesNear } from '../../src/engine/molstar/structure/symmetry';
import { loadFixture, selectIn } from './load-fixture';

let hemoglobin: Structure;
let crambin: Structure;
let lysozyme: Structure;
beforeAll(async () => {
  [hemoglobin, crambin, lysozyme] = await Promise.all([
    loadFixture('4hhb'),
    loadFixture('1crn'),
    loadFixture('1lyz'),
  ]);
});
const chain = (id: string, more = ''): Atoms => selectIn(hemoglobin, `chain ${id}${more}`);
const USUAL = { cutoff: 2, cycles: 5 };

describe('superposition', () => {
  it('by sequence fits the two alpha chains of hemoglobin on each other', () => {
    const { result, matrix } = fitBySequence(chain('C'), chain('A'), USUAL);
    expect(result.rmsd).toBeLessThan(0.5);
    expect(result.atoms).toBeGreaterThan(900);
    expect(Mat4.isRotationAndTranslation(matrix, 1e-4)).toBe(true);
  });
  it('by structure fits alpha on beta, which fold alike', () => {
    const { result } = fitByStructure(chain('B'), chain('A'));
    expect(result.score).toBeGreaterThan(0.8);
    expect(result.rmsd).toBeLessThan(2);
    expect(result.atoms).toBeGreaterThan(130);
  });
  it('leaves nothing out when it isn’t to try again', () => {
    const { result } = fitBySequence(chain('B'), chain('A'), { cutoff: 2, cycles: 0 });
    expect(result.rejected).toBe(0);
  });
  it('compares atoms as they are, and as well as they can fit', () => {
    const [a, c] = [chain('A', ' and name CA'), chain('C', ' and name CA')];
    const now = compareAtoms(c, a, false);
    const best = compareAtoms(c, a, true);
    expect(now.atoms).toBe(141);
    expect(now.rmsd).toBeGreaterThan(10);
    expect(best.rmsd).toBeLessThan(0.5);
    expect(compareAtoms(a, a, false).rmsd).toBeCloseTo(0, 6);
  });
  it('explains what can’t be compared', () => {
    expect(() => fitBySequence(chain('A', ' and resn HEM'), chain('A'), USUAL)).toThrow();
    expect(() =>
      compareAtoms(chain('A', ' and resn HOH'), chain('B', ' and name CA'), true),
    ).toThrow();
  });
});

describe('crystal neighbours', () => {
  it('are named after their operator and touch the molecule', async () => {
    const around = selectIn(lysozyme, 'polymer');
    const mates = await matesNear(lysozyme.model, around, 4, null);
    expect(mates.length).toBeGreaterThan(3);
    expect(mates.length).toBeLessThan(20);
    for (const { name } of mates) expect(name).toMatch(/^\d+_\d{3}$/);
    expect(mates.map(({ name }) => name)).not.toContain('1_555');
    expect((await matesNear(lysozyme.model, around, 12, null)).length).toBeGreaterThan(
      mates.length,
    );
  });
  it('move along with the molecule', async () => {
    const [usual] = await matesNear(lysozyme.model, selectIn(lysozyme, 'polymer'), 4, null);
    const moved = Mat4.fromTranslation(Mat4(), Vec3.create(100, 0, 0));
    const there = Structure.transform(lysozyme, moved);
    const [mate] = await matesNear(lysozyme.model, selectIn(there, 'polymer'), 4, moved);
    expect(mate!.name).toBe(usual!.name);
  });
});

describe('hydrogens', () => {
  const add = (structure: Structure) =>
    Task.create('Hydrogens', (ctx) =>
      hydrogenate(
        ctx,
        structure.model,
        new Uint8Array(structure.model.atomicHierarchy.atoms._rowCount).fill(1),
      ),
    ).run();

  it('are as many as crambin has', async () => {
    expect(canHydrogenate(crambin.model)).toBe(true);
    const made = (await add(crambin))!;
    const after = Structure.ofModel(made.model);
    // C202 H315 N55 O64 S6, whose charged groups can have a few more or fewer.
    expect(made.added).toBeGreaterThan(305);
    expect(made.added).toBeLessThan(325);
    expect(after.elementCount).toBe(327 + made.added);
    expect([...made.matches].filter((one) => one < 0)).toHaveLength(made.added);
    expect([...made.parents].every((one) => one >= 0)).toBe(true);
  });
  it('are at the length of a bond from their atom, and away from others', async () => {
    const { model, matches, parents } = (await add(crambin))!;
    const { x, y, z } = model.atomicConformation;
    const old = crambin.model.atomicConformation;
    let nearest = Infinity;
    matches.forEach((match, i) => {
      if (match >= 0) return;
      const to = (points: typeof old, j: number) =>
        Math.hypot(points.x[j]! - x[i]!, points.y[j]! - y[i]!, points.z[j]! - z[i]!);
      const parent = parents[i]!;
      expect(to(old, parent)).toBeGreaterThan(0.9);
      expect(to(old, parent)).toBeLessThan(1.4);
      for (let j = 0; j < old.x.length; j++) {
        if (j !== parent) nearest = Math.min(nearest, to(old, j));
      }
    });
    expect(nearest).toBeGreaterThan(1.2);
  });
  it('leave the chains in the order of the file, and every atom in its place', async () => {
    const { model, matches } = (await add(hemoglobin))!;
    const chains = (structure: Structure) => sequencesOf(structure).chains.map(({ id }) => id);
    expect(chains(Structure.ofModel(model))).toEqual(['A', 'B', 'C', 'D']);
    const [now, old] = [model.atomicConformation, hemoglobin.model.atomicConformation];
    const names = (one: typeof model) => one.atomicHierarchy.atoms.label_atom_id;
    matches.forEach((match, i) => {
      if (match < 0) return;
      // New coordinates have fewer digits.
      const off = Math.hypot(now.x[i]! - old.x[match]!, now.z[i]! - old.z[match]!);
      if (off > 1e-4) throw new Error(`Atom ${i} is ${off} Å away`);
      if (names(model).value(i) !== names(hemoglobin.model).value(match)) throw new Error('name');
    });
  });
  it('are not added twice', async () => {
    const { model } = (await add(crambin))!;
    expect(await add(Structure.ofModel(model))).toBeNull();
  });
  it('point to the corners of a tetrahedron', () => {
    const bond = { at: Vec3.create(1.5, 0, 0), others: [] };
    const three = directionsFor(Vec3.create(0, 0, 0), [bond as never], AtomGeometry.Tetrahedral, 3);
    expect(three).toHaveLength(3);
    for (const direction of three) {
      expect((Math.acos(direction[0]!) * 180) / Math.PI).toBeCloseTo(109.5, 0);
    }
    expect((Vec3.angle(three[0]!, three[1]!) * 180) / Math.PI).toBeCloseTo(109.5, 0);
  });
});

describe('files', () => {
  const reread = async (text: string) => {
    const parsed = await parsePDB(text, 'x').run();
    if (parsed.isError) throw new Error(parsed.message);
    const trajectory = await trajectoryFromPDB(parsed.result).run();
    return Structure.ofModel(await Task.resolveInContext(trajectory.getFrameAtIndex(0)));
  };

  it('have the same atoms when they are read again', async () => {
    const atoms = chain('A');
    const text = exportAtoms([{ name: '4hhb', atoms }], 'pdb');
    const again = await reread(text);
    expect(again.elementCount).toBe(Atoms.toStructure(atoms).elementCount);
    expect(
      compareAtoms(selectIn(again, 'name CA'), chain('A', ' and name CA'), false).rmsd,
    ).toBeLessThan(0.001);
    expect(text).toMatch(/^HETATM.{6}FE {3}HEM A 142/m);
    expect(
      text
        .split('\n')
        .filter(Boolean)
        .every((line) => line.length <= 80),
    ).toBe(true);
  });
  it('can be mmCIF as well', () => {
    const text = exportAtoms([{ name: '4hhb', atoms: chain('A', ' and name CA') }], 'mmcif');
    expect(text).toMatch(/^data_4HHB/);
    expect(text).toContain('_atom_site.');
  });
});
