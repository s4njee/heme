import { beforeAll, describe, expect, test } from 'vitest';
import type { Model } from 'molstar/lib/mol-model/structure';
import { trajectoryAlong } from '../../src/engine/molstar/render/copies';
import { visit } from '../../src/engine/molstar/structure/guests';
import { linksIn } from '../../src/engine/molstar/structure/links';
import { type Path, pathBetween, presenceAt } from '../../src/engine/molstar/structure/morph';
import { Task } from 'molstar/lib/mol-task';
import { Structure, Unit } from 'molstar/lib/mol-model/structure';
import { loadAssembly, loadFixture, loadModels, selectIn } from './load-fixture';

const STATES = 11;

describe('from haemoglobin without oxygen to haemoglobin with it', () => {
  let model: Model;
  let tense: Structure;
  let path: Path;
  const at = (state: number, atom: number) => path.places[state]!.subarray(3 * atom, 3 * atom + 3);
  const apart = (state: number, a: number, b: number) =>
    Math.hypot(...[0, 1, 2].map((k) => at(state, a)[k]! - at(state, b)[k]!));
  /** The atom called `name` in a residue of a chain. */
  const atom = (chain: string, residue: number, name: string) => {
    const { atoms, residues, chains, residueAtomSegments, chainAtomSegments } =
      model.atomicHierarchy;
    for (let i = 0; i < atoms._rowCount; i++) {
      if (atoms.label_atom_id.value(i) !== name) continue;
      if (residues.auth_seq_id.value(residueAtomSegments.index[i as never]!) !== residue) continue;
      if (chains.auth_asym_id.value(chainAtomSegments.index[i as never]!) === chain) return i;
    }
    throw new Error(`No ${name} in ${chain}/${residue}`);
  };

  beforeAll(async () => {
    tense = await loadFixture('4hhb');
    model = tense.models[0]!;
    // Its file lists half of the molecule. The crystal's symmetry gives the other.
    const relaxed = await loadAssembly((await loadModels('2dn1'))[0]!, '1');
    const [ours, theirs] = [tense, relaxed].map((one) => selectIn(one, 'not solvent'));
    path = pathBetween(model, ours!, theirs!, STATES);
  });

  test('pairs the four chains, and moves as far as the two differ', () => {
    expect(path).toMatchObject({ chains: 4, leftOut: 0 });
    expect(path.rmsd).toBeGreaterThan(1.5);
    expect(path.rmsd).toBeLessThan(3.5);
  });

  test('starts where the first structure is', () => {
    const { x, y, z } = model.atomicConformation;
    for (const i of [0, 1000, 4000]) {
      expect(
        [...at(0, i)].map((v, k) => v - [x, y, z][k]![i]!).every((d) => Math.abs(d) < 1e-3),
      ).toBe(true);
    }
  });

  test('keeps bonds as long as they are', () => {
    const { x, y, z } = model.atomicConformation;
    let worst = 0;
    const { offsets } = model.atomicHierarchy.residueAtomSegments;
    for (let residue = 0; residue < offsets.length - 1; residue++) {
      for (let a = offsets[residue]!; a < offsets[residue + 1]!; a++) {
        if (!path.kept[a]) continue;
        for (let b = a + 1; b < offsets[residue + 1]!; b++) {
          if (
            Math.hypot(
              x[a as never]! - x[b as never]!,
              y[a as never]! - y[b as never]!,
              z[a as never]! - z[b as never]!,
            ) > 1.95
          )
            continue;
          for (let state = 1; state < STATES; state++) {
            const [from, to] = [apart(0, a, b), apart(STATES - 1, a, b)];
            const now = apart(state, a, b);
            worst = Math.max(worst, now - Math.max(from, to), Math.min(from, to) - now);
          }
        }
      }
    }
    expect(worst).toBeLessThan(0.3);
  });

  test('keeps each heme in its pocket, and leaves out what has no partner', () => {
    for (const chain of ['A', 'B', 'C', 'D']) {
      const [heme, histidine] = [
        atom(chain, chain === 'A' || chain === 'C' ? 142 : 148, 'FE'),
        atom(chain, chain === 'A' || chain === 'C' ? 87 : 92, 'NE2'),
      ];
      const all = path.places.map((_, state) => apart(state, heme, histidine));
      expect(Math.max(...all)).toBeLessThan(2.6);
    }
  });

  test('brings the halves closer, evenly', () => {
    const [a, b] = [atom('B', 146, 'CA'), atom('D', 146, 'CA')];
    const all = path.places.map((_, state) => apart(state, a, b));
    expect(all.at(-1)!).toBeLessThan(all[0]! - 5);
    all.slice(1).forEach((d, i) => expect(d).toBeLessThan(all[i]! + 0.05));
  });

  test('makes models that only differ in where their atoms are', () => {
    const states = trajectoryAlong(model, linksIn(tense), path.places);
    expect(states.frameCount).toBe(STATES);
    const last = states.getFrameAtIndex(STATES - 1) as Model;
    expect(last.atomicHierarchy).toBe(model.atomicHierarchy);
    expect(last.atomicConformation.x[5 as never]).toBeCloseTo(at(STATES - 1, 5)[0]!, 4);
    const structure = Structure.ofModel(last);
    const bonds = (of: Structure) => [
      ...of.units.map((unit) => Unit.isAtomic(unit) && unit.bonds.edgeCount),
      of.interUnitBonds.edgeCount,
    ];
    expect(bonds(structure)).toEqual(bonds(tense));
    expect(structure.elementCount).toBe(model.atomicHierarchy.atoms._rowCount);
  });
});

describe('what only one of the two has', () => {
  let tense: Structure;
  let relaxed: Structure;
  beforeAll(async () => {
    tense = await loadFixture('4hhb');
    relaxed = await loadAssembly((await loadModels('2dn1'))[0]!, '1');
  });
  const between = (from: Structure, to: Structure) => {
    const [a, b] = [from, to].map((one) => selectIn(one, 'not solvent'));
    return pathBetween(from.models[0]!, a!, b!, 5);
  };
  const named = (model: Model, name: string, component: string) => {
    const { atoms } = model.atomicHierarchy;
    return Array.from({ length: atoms._rowCount }, (_, i) => i).filter(
      (i) => atoms.label_comp_id.value(i) === component && atoms.label_atom_id.value(i) === name,
    );
  };

  test('comes along if it is bound to what both have', async () => {
    const path = between(tense, relaxed);
    // Oxygen on each heme, but not the toluene that the crystal was grown with.
    expect(path.guests.map(({ source }) => source.ref.residueName)).toEqual(Array(4).fill('OXY'));
    const model = tense.models[0]!;
    const { atoms } = model.atomicHierarchy;
    for (const { anchor } of path.guests) expect(atoms.label_atom_id.value(anchor)).toBe('FE');

    const visited = await Task.create('Visit', (ctx) =>
      visit(ctx, model, path, linksIn(tense)),
    ).run();
    const places = visited.path.places;
    const [irons, near] = [
      named(visited.model, 'FE', 'HEM'),
      [...named(visited.model, 'O1', 'OXY'), ...named(visited.model, 'O2', 'OXY')],
    ];
    expect(irons).toHaveLength(4);
    expect(near).toHaveLength(8);
    const distances = places.map((at) =>
      irons.map((iron) =>
        Math.min(
          ...near.map((o) =>
            Math.hypot(...[0, 1, 2].map((k) => at[3 * iron + k]! - at[3 * o + k]!)),
          ),
        ),
      ),
    );
    for (const distance of distances.flat()) {
      expect(distance).toBeGreaterThan(1.6);
      expect(distance).toBeLessThan(2.4);
    }
    // What was there before is where it was going anyway.
    visited.matches.forEach((old, atom) => {
      expect(visited.path.arriving[atom]).toBe(old < 0 ? 1 : 0);
      if (old < 0) return;
      for (const state of [0, 4]) {
        expect(places[state]![3 * atom]).toBe(path.places[state]![3 * old]);
      }
    });
  });

  test('leaves the rest of the molecule as it was', async () => {
    const model = tense.models[0]!;
    const path = between(tense, relaxed);
    const links = linksIn(tense);
    const visited = await Task.create('Visit', (ctx) => visit(ctx, model, path, links)).run();
    const now = Structure.ofModel(
      trajectoryAlong(visited.model, visited.links, visited.path.places).getFrameAtIndex(
        4,
      ) as Model,
    );
    const chains = (of: Structure) =>
      of.units.flatMap((unit) =>
        Unit.isAtomic(unit) && unit.polymerElements.length > 0
          ? [[unit.elements.length, unit.polymerElements.length, unit.bonds.edgeCount]]
          : [],
      );
    expect(chains(now)).toEqual(chains(tense));
    // Each oxygen has one bond of its own and one to its iron.
    expect(visited.links).toHaveLength(links.length + 8);
  });

  test('goes, the other way round', () => {
    const file = Structure.ofModel(relaxed.models[0]!);
    const [ours, theirs] = [selectIn(file, 'not solvent'), selectIn(tense, 'chain A+B')];
    const path = pathBetween(file.models[0]!, ours, theirs, 5);
    expect(path.guests).toEqual([]);
    const { atoms } = file.models[0]!.atomicHierarchy;
    const leaving = Array.from(path.leaving).flatMap((one, i) =>
      one ? [atoms.label_comp_id.value(i as never)] : [],
    );
    expect(leaving).toEqual(Array(4).fill('OXY'));
  });

  test('is there for the last part of the way only', () => {
    expect([0, 0.1, 0.6, 1].map(presenceAt)).toEqual([0, 0, 1, 1]);
    expect(presenceAt(0.35)).toBeCloseTo(0.5);
  });
});

test('refuses molecules with nothing in common', async () => {
  const [lysozyme, crambin] = await Promise.all([loadFixture('1lyz'), loadFixture('1crn')]);
  const [a, b] = [lysozyme, crambin].map((one) => selectIn(one, 'polymer'));
  expect(() => pathBetween(lysozyme.models[0]!, a!, b!, 3)).toThrow('no chain in common');
});
