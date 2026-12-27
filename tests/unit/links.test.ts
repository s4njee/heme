import { describe, expect, it } from 'vitest';
import { type Structure, Unit } from 'molstar/lib/mol-model/structure';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { loadFixture, selectIn } from './load-fixture';

/** Every bond within the chains, such as “A 45 C – A 46 N”, with its order and flags. */
function bondsOf(structure: Structure): string[] {
  const bonds: string[] = [];
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const { atoms, residues, chains } = unit.model.atomicHierarchy;
    const nameOf = (index: number) => {
      const element = unit.elements[index]!;
      const chain = chains.auth_asym_id.value(unit.chainIndex[element]!);
      const residue = residues.auth_seq_id.value(unit.residueIndex[element]!);
      return `${chain} ${residue} ${atoms.label_atom_id.value(element)}`;
    };
    const { a, b, edgeCount, edgeProps } = unit.bonds;
    for (let i = 0; i < edgeCount * 2; i++) {
      if (a[i]! > b[i]!) continue;
      const { order, flags } = edgeProps;
      bonds.push(`${nameOf(a[i]!)} – ${nameOf(b[i]!)} (${order[i]}, ${flags[i]})`);
    }
  }
  return bonds.sort();
}

describe('links between residues', () => {
  it('adds the nine peptide bonds of 4HHB that Mol* finds too long, and nothing else', async () => {
    const before = bondsOf(await loadFixture('4hhb', { linked: false }));
    const after = bondsOf(await loadFixture('4hhb'));
    expect(new Set(after).size).toBe(after.length);
    expect(before.filter((bond) => !after.includes(bond))).toEqual([]);
    // Covalent (1) and computed (32), like Mol*'s own bonds between residues.
    expect(after.filter((bond) => !before.includes(bond))).toEqual([
      'A 3 C – A 4 N (1, 33)',
      'A 45 C – A 46 N (1, 33)',
      'B 74 C – B 75 N (1, 33)',
      'B 76 C – B 77 N (1, 33)',
      'B 81 C – B 82 N (1, 33)',
      'C 82 C – C 83 N (1, 33)',
      'D 17 C – D 18 N (1, 33)',
      'D 73 C – D 74 N (1, 33)',
      'D 95 C – D 96 N (1, 33)',
    ]);
    expect(before).toContain('A 4 C – A 5 N (1, 33)');
  });

  it('leaves no break in lysozyme, where one bond is even longer', async () => {
    const structure = await loadFixture('1lyz');
    const links = bondsOf(structure).filter((bond) => / C – A \d+ N /.test(bond));
    expect(links).toHaveLength(128);
    expect(links).toContain('A 9 C – A 10 N (1, 33)');
    expect(Atoms.size(selectIn(structure, 'bymolecule resi 1 and polymer'))).toBe(1001);
  });

  it.each(['1crn', '1bna'])('leaves %s as it is', async (id) => {
    const before = bondsOf(await loadFixture(id, { linked: false }));
    expect(bondsOf(await loadFixture(id))).toEqual(before);
  });

  it('are kept when only part of a structure is drawn', async () => {
    const structure = await loadFixture('4hhb');
    const part = Atoms.toStructure(selectIn(structure, 'chain A and resi 44-47 and backbone'));
    expect(bondsOf(part)).toContain('A 45 C – A 46 N (1, 33)');
  });
});
