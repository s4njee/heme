import { describe, expect, it } from 'vitest';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { type ElementIndex, type Structure, Unit } from 'molstar/lib/mol-model/structure';
import {
  AMINO_ACIDS,
  buildSideChain,
  CHI_ATOMS,
  chiCount,
  dihedralOf,
  placeBeta,
  rotamersOf,
  SIDE_CHAINS,
} from '../../src/engine/molstar/structure/sidechains';
import { loadFixture } from './load-fixture';

/** Every residue of a structure, as its atoms by name, keeping the first alternate only. */
function residuesOf(structure: Structure) {
  const found: { component: string; where: string; atoms: Map<string, Vec3> }[] = [];
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const { atoms, residues, residueAtomSegments, chains, chainAtomSegments } =
      unit.model.atomicHierarchy;
    const { label_atom_id, auth_comp_id, label_alt_id } = atoms;
    let current = -1;
    for (const element of unit.elements as ArrayLike<ElementIndex> as ElementIndex[]) {
      const residue = residueAtomSegments.index[element]!;
      if (residue !== current) {
        current = residue;
        const chain = chainAtomSegments.index[element]!;
        found.push({
          component: auth_comp_id.value(element),
          where: `${chains.auth_asym_id.value(chain)} ${residues.auth_seq_id.value(residue)}`,
          atoms: new Map(),
        });
      }
      const alternate = label_alt_id.value(element);
      if (alternate && alternate !== 'A') continue;
      const own = found[found.length - 1]!.atoms;
      const name = label_atom_id.value(element);
      if (!own.has(name)) own.set(name, unit.conformation.position(element, Vec3()));
    }
  }
  return found;
}

/** The χ angles of a residue as it is in the structure. */
function chisOf(component: string, atoms: ReadonlyMap<string, Vec3>): number[] | null {
  const chis: number[] = [];
  for (const names of CHI_ATOMS[component] ?? []) {
    const places = names.map((name) => atoms.get(name));
    if (places.some((place) => !place)) return null;
    const [a, b, c, d] = places as Vec3[];
    chis.push(dihedralOf(a!, b!, c!, d!));
  }
  return chis;
}

describe('side chains', () => {
  it('knows the 20 amino acids and how many χ angles each turns on', () => {
    expect(AMINO_ACIDS).toHaveLength(20);
    expect(chiCount('GLY')).toBe(0);
    expect(chiCount('ALA')).toBe(0);
    expect(chiCount('ser')).toBe(1);
    expect(chiCount('ARG')).toBe(4);
    // Every atom after CB can be placed from atoms that come before it.
    for (const [component, atoms] of Object.entries(SIDE_CHAINS)) {
      const placed = new Set(['N', 'CA', 'C', 'CB']);
      for (const one of atoms) {
        expect([component, one.name, one.from.filter((from) => !placed.has(from))]).toEqual([
          component,
          one.name,
          [],
        ]);
        placed.add(one.name);
      }
      expect(CHI_ATOMS[component] ?? []).toHaveLength(chiCount(component));
    }
  });

  it('has a rotamer library whose shapes have the right number of angles', () => {
    expect(rotamersOf('ALA')).toEqual([]);
    const [leucine] = rotamersOf('leu');
    expect(leucine?.name).toBe('mt');
    expect(leucine?.chis).toEqual([-66, 174]);
    expect(leucine?.frequency).toBeCloseTo(0.6454, 6);
    for (const component of AMINO_ACIDS) {
      for (const { name, frequency, chis } of rotamersOf(component)) {
        expect([component, name, chis.length]).toEqual([component, name, chiCount(component)]);
        expect(frequency).toBeGreaterThan(0);
      }
    }
    // The most common shapes come first.
    for (const component of AMINO_ACIDS) {
      const all = rotamersOf(component);
      expect(all.map(({ frequency }) => frequency)).toEqual(
        [...all].sort((a, b) => b.frequency - a.frequency).map(({ frequency }) => frequency),
      );
    }
  });

  it('builds the side chains of a real structure back from their own χ angles', async () => {
    const off = new Map<string, number[]>();
    for (const id of ['1lyz', '4hhb']) {
      for (const { component, where, atoms } of residuesOf(await loadFixture(id))) {
        if (!(component in SIDE_CHAINS) || component === 'GLY') continue;
        const [n, ca, c, cb] = ['N', 'CA', 'C', 'CB'].map((name) => atoms.get(name));
        const chis = chisOf(component, atoms);
        if (!n || !ca || !c || !cb || !chis || chis.length !== chiCount(component)) continue;
        const built = buildSideChain(component, { n, ca, c, cb }, chis);
        void where;
        for (const [name, place] of built) {
          const real = atoms.get(name);
          if (!real) continue;
          if (!off.has(component)) off.set(component, []);
          off.get(component)!.push(Vec3.distance(place, real));
        }
      }
    }
    // Ideal geometry, so atoms land near the real ones, not on top of them: these entries are
    // old, and their own bond angles are some way off ideal.
    const middle = [...off].map(([component, all]) => {
      const sorted = [...all].sort((a, b) => a - b);
      return [component, Math.round(100 * sorted[Math.floor(sorted.length / 2)]!) / 100] as const;
    });
    expect(middle.filter(([, one]) => one > 0.5)).toEqual([]);
    expect(middle).toHaveLength(19);
  });

  it('puts CB where the backbone leaves room for it', async () => {
    const off: number[] = [];
    for (const id of ['1crn']) {
      for (const { component, atoms } of residuesOf(await loadFixture(id))) {
        const [n, ca, c, cb] = ['N', 'CA', 'C', 'CB'].map((name) => atoms.get(name));
        if (!(component in SIDE_CHAINS) || !n || !ca || !c || !cb) continue;
        off.push(Vec3.distance(placeBeta(n, ca, c), cb));
      }
    }
    off.sort((a, b) => a - b);
    // Crambin was solved at 0.9 Å, so its own geometry is close to the ideal one.
    expect(off.length).toBeGreaterThan(40);
    expect(off[Math.floor(off.length / 2)]!).toBeLessThan(0.15);
  });
});
