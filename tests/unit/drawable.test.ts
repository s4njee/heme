import { Column } from 'molstar/lib/mol-data/db';
import { type Structure, StructureProperties as P } from 'molstar/lib/mol-model/structure';
import { describe, expect, it } from 'vitest';
import { radiusByFactor } from '../../src/engine/molstar/render/putty';
import { Atoms, describeAtom } from '../../src/engine/molstar/structure/atoms';
import { drawable, type Filter, loneAtoms } from '../../src/engine/molstar/structure/drawable';
import { domainsOf, split } from '../../src/engine/molstar/structure/domains';
import { peculiaritiesOf } from '../../src/engine/molstar/structure/peculiarities';
import { loadFixture, selectIn } from './load-fixture';

const everything: Filter = { hydrogens: 'all', alternate: 'all' };
const drawn = (structure: Structure, filter: Partial<Filter>) =>
  drawable(Atoms.all(structure), { ...everything, ...filter });

describe('alternate locations', () => {
  it('counts the residues that have them', async () => {
    const insulin = await loadFixture('4ins');
    expect(peculiaritiesOf(insulin.models[0]!)).toEqual({
      hydrogens: false,
      alternates: ['A', 'B'],
      alternateResidues: 7,
    });
  });

  it('draws one of them, and all that has only one', async () => {
    const insulin = await loadFixture('4ins');
    const count = (expression: string) => Atoms.size(selectIn(insulin, expression));
    for (const [id, other] of [
      ['A', 'B'],
      ['B', 'A'],
    ] as const) {
      const atoms = drawn(insulin, { alternate: id });
      expect(Atoms.size(atoms)).toBe(count('all') - count(`alt ${other}`));
      expect(Atoms.areIntersecting(atoms, selectIn(insulin, `alt ${other}`))).toBe(false);
    }
  });

  it('falls back to the most common location where the wanted one is missing', async () => {
    const insulin = await loadFixture('4ins');
    const atoms = drawn(insulin, { alternate: 'Z' });
    const residues = Atoms.size(selectIn(insulin, 'byres not alt "" and name CA'));
    expect(Atoms.size(Atoms.intersect(atoms, selectIn(insulin, 'byres not alt ""')))).toBeGreaterThan(residues); // prettier-ignore
    const seen = new Map<string, Set<string>>();
    Atoms.forEachLocation(atoms, (location) => {
      const id = P.atom.label_alt_id(location);
      const key = String(P.residue.key(location));
      if (id) seen.set(key, (seen.get(key) ?? new Set()).add(id));
    });
    expect(seen.size).toBe(7);
    expect([...seen.values()].every((ids) => ids.size === 1)).toBe(true);
  });

  it('are told of an atom, and of a residue', async () => {
    const insulin = await loadFixture('4ins');
    const [one, two] = [selectIn(insulin, 'alt B'), selectIn(insulin, 'byres alt B')];
    const first = Atoms.getFirstLocation(one)!;
    const atom = selectIn(insulin, `alt B and id ${P.atom.id(first)}`);
    expect(describeAtom('4ins', 0, atom)).toMatchObject({ alternate: 'B', alternates: ['A', 'B'] });
    expect(describeAtom('4ins', 0, two)).toMatchObject({ alternate: '', alternates: ['A', 'B'] });
  });
});

describe('hydrogens', () => {
  it('are hidden, or only those on carbon', async () => {
    const ubiquitin = await loadFixture('1d3z');
    const count = (expression: string) => Atoms.size(selectIn(ubiquitin, expression));
    expect(Atoms.size(drawn(ubiquitin, { hydrogens: 'none' }))).toBe(count('not hydro'));
    // By bonds rather than by distance, which is how the engine decides.
    const polar = count('hydro and bound_to elem N+O+S');
    expect(polar).toBeGreaterThan(100);
    expect(Atoms.size(drawn(ubiquitin, { hydrogens: 'polar' }))).toBe(count('not hydro') + polar);
  });
});

describe('loneAtoms', () => {
  it('finds waters and ions, and nothing that is bonded', async () => {
    const hemoglobin = await loadFixture('4hhb');
    const lone = loneAtoms(hemoglobin);
    expect(Atoms.areEqual(lone, selectIn(hemoglobin, 'solvent or resn PO4'))).toBe(true);
  });
});

describe('domains', () => {
  it('keeps each globin chain whole, and numbers them as in the file', async () => {
    const model = (await loadFixture('4hhb')).models[0]!;
    const { residueAtomSegments, chainAtomSegments, chains } = model.atomicHierarchy;
    const found = new Map<string, Set<number>>();
    domainsOf(model).forEach((domain, residue) => {
      if (domain < 0) return;
      const chain = chainAtomSegments.index[residueAtomSegments.offsets[residue]!]!;
      const name = chains.auth_asym_id.value(chain);
      found.set(name, (found.get(name) ?? new Set()).add(domain));
    });
    expect([...found].sort().map(([name, domains]) => [name, ...domains])).toEqual([['A', 0], ['B', 1], ['C', 2], ['D', 3]]); // prettier-ignore
  });

  /** A compact ball of residues around a point, wound up layer by layer. */
  const ball = (x: number): [number, number, number][] =>
    Array.from({ length: 80 }, (_, i) => {
      const [layer, row, place] = [Math.floor(i / 20), Math.floor((i % 20) / 5), i % 5];
      return [x + layer * 5, row * 5, (row % 2 ? 4 - place : place) * 3.8];
    });

  it('separates two balls on a string', () => {
    expect(split([...ball(0), ...ball(40)]).map((domain) => domain.length)).toEqual([80, 80]);
    expect(split(ball(0))).toHaveLength(1);
  });

  it('separates a ball from the middle of another one', () => {
    const outer = ball(0);
    const chain = [...outer.slice(0, 40), ...ball(40), ...outer.slice(40)];
    const [first, second] = split(chain);
    expect(first).toEqual([...Array(40).keys(), ...[...Array(40).keys()].map((i) => i + 120)]);
    expect(second).toEqual([...Array(80).keys()].map((i) => i + 40));
  });
});

describe('putty', () => {
  it('is thicker where the B-factor is higher, within limits', async () => {
    const radius = radiusByFactor((await loadFixture('4hhb')).models[0]!);
    const radii = [0, 5, 10, 20, 30, 50, 1000].map(radius);
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
    expect([radii[0], radii.at(-1)]).toEqual([0.2, 1.6]);
  });

  it('has one thickness when every atom has the same', async () => {
    const model = (await loadFixture('1crn')).models[0]!;
    const { rowCount } = model.atomicConformation.B_iso_or_equiv;
    const B_iso_or_equiv = Column.ofConst(0, rowCount, Column.Schema.float);
    const radius = radiusByFactor({
      ...model,
      atomicConformation: { ...model.atomicConformation, B_iso_or_equiv },
    });
    expect(radius(0)).toBeCloseTo(0.4);
  });
});
