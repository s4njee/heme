import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Task } from 'molstar/lib/mol-task';
import { beforeAll, describe, expect, it } from 'vitest';
import { LABEL, placeResidues } from '../../src/analysis/ligand-diagram';
import type { LigandDiagram } from '../../src/engine';
import { moleculeIn } from '../../src/engine/molstar/structure/focus';
import { prepareContacts } from '../../src/engine/molstar/structure/interactions';
import { layOut, type Point, smallRings } from '../../src/engine/molstar/structure/ligand-layout';
import { loadFixture, selectIn } from './load-fixture';

interface Flat {
  readonly at: readonly Point[];
  readonly bonds: readonly (readonly [number, number])[];
}

async function flatten(id: string, selection: string): Promise<Flat> {
  const structure = await loadFixture(id);
  await Task.create('', (ctx) => prepareContacts(ctx, structure.models[0]!)).run();
  const molecule = moleculeIn({ object: 1, name: 'x', atoms: selectIn(structure, selection) });
  const bonds = molecule.bonds.map(({ a, b }) => [a, b] as const);
  const atoms = molecule.atoms.map(({ unit, atom }) => unit.conformation.position(atom, Vec3()));
  return { at: layOut({ atoms, bonds }), bonds };
}

const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('drawing a ligand flat', () => {
  let heme: Flat;
  let arginine: Flat;
  beforeAll(async () => {
    heme = await flatten('4hhb', 'chain A and resn HEM');
    arginine = await flatten('4hhb', 'chain A and resi 92');
  });

  it('finds the rings of a heme', () => {
    const rings = smallRings(heme.at.length, heme.bonds).map((ring) => ring.length);
    expect(rings.filter((size) => size === 5)).toHaveLength(4);
  });

  it('keeps atoms apart, and bonds about as long as each other', () => {
    for (const { at, bonds } of [heme, arginine]) {
      const bonded = new Set(bonds.flatMap(([a, b]) => [`${a} ${b}`, `${b} ${a}`]));
      at.forEach((one, i) =>
        at.slice(i + 1).forEach((other, j) => {
          const least = bonded.has(`${i} ${i + 1 + j}`) ? 0.6 : 0.5;
          expect(far(one, other)).toBeGreaterThan(least);
        }),
      );
      for (const [a, b] of bonds) expect(far(at[a]!, at[b]!)).toBeLessThan(1.6);
    }
  });

  it('draws chains as zigzags', () => {
    const { at, bonds } = arginine;
    const next = at.map((_, i) => bonds.flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : [])));
    next.forEach((own, i) => {
      if (own.length !== 2) return;
      const [a, b] = own.map((one) => at[one]!) as [Point, Point];
      // Straight on, it would be 2.
      expect(far(a, b)).toBeLessThan(1.85);
      expect(far(a, at[i]!)).toBeCloseTo(1, 1);
    });
  });
});

describe('putting residues around it', () => {
  const residue = { distance: 3, kinds: [], side: 0, buried: 0 } as never;
  const hexagon = Array.from({ length: 6 }, (_, i) => [
    Math.cos((i * Math.PI) / 3),
    Math.sin((i * Math.PI) / 3),
  ]) as unknown as Point[];
  const diagram: LigandDiagram = {
    atoms: hexagon.map((at) => ({ name: 'C', element: 'C', charge: 0, hydrogens: 1, at })),
    bonds: hexagon.map((_, i) => ({ a: i, b: (i + 1) % 6, order: 1, aromatic: false })),
    rings: [[0, 1, 2, 3, 4, 5]],
    residues: Array.from({ length: 9 }, () => residue),
    // Four at the same atom, one at the whole ring, and one with two lines.
    links: [
      ...[0, 1, 2, 3].map((at) => ({ kind: 'hydrophobic' as const, atoms: [0], residue: at })),
      { kind: 'pi_stacking' as const, atoms: [0, 1, 2, 3, 4, 5], residue: 4 },
      { kind: 'hbond' as const, atoms: [3], residue: 5 },
      { kind: 'hbond' as const, atoms: [4], residue: 5 },
      { kind: 'hbond' as const, atoms: [2], residue: 7 },
    ].map((link) => ({ ...link, distance: 3 })),
  };
  const placed = placeResidues(diagram);

  it('has a label for each residue with an interaction, once', () => {
    expect(placed.residues.map((one) => one.residue).sort()).toEqual([0, 1, 2, 3, 4, 5, 7]);
    expect(placed.links).toHaveLength(8);
  });

  it('covers neither atoms nor other labels, and fits in its box', () => {
    const { min, max } = placed.box;
    placed.residues.forEach(({ at }, i) => {
      for (const { at: atom } of diagram.atoms) {
        const over = Math.abs(at[0] - atom[0]) < LABEL.x && Math.abs(at[1] - atom[1]) < LABEL.y;
        expect(over).toBe(false);
      }
      for (const { at: other } of placed.residues.slice(i + 1)) {
        const over =
          Math.abs(at[0] - other[0]) < 2 * LABEL.x && Math.abs(at[1] - other[1]) < 2 * LABEL.y;
        expect(over).toBe(false);
      }
      expect(at[0] - LABEL.x).toBeGreaterThanOrEqual(min[0]);
      expect(at[1] + LABEL.y).toBeLessThanOrEqual(max[1]);
    });
  });

  it('leaves room on the lines that have a number', () => {
    for (const { link, from, to } of placed.links) {
      if (diagram.links[link]!.kind === 'hbond') expect(far(from, to)).toBeGreaterThan(1.4);
    }
  });
});
