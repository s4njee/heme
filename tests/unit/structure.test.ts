import { describe, expect, it } from 'vitest';
import { Atoms, classifyAtoms } from '../../src/engine/molstar/structure/atoms';
import { summarize } from '../../src/engine/molstar/structure/summary';
import { sentenceCase } from '../../src/util/text';
import { loadFixture } from './load-fixture';

describe('summaries', () => {
  it('describes hemoglobin', async () => {
    const structure = await loadFixture('4hhb');
    expect(summarize(structure, classifyAtoms(structure))).toEqual({
      title: expect.stringContaining('human deoxyhaemoglobin'),
      atoms: 4779,
      hydrogens: false,
      alternates: [],
      alternateResidues: 0,
      residues: 574,
      chains: ['A', 'B', 'C', 'D'],
      chainCount: 4,
      ligands: ['HEM', 'PO4'],
      waters: 221,
      assemblies: [],
      predicted: false,
      experiment: { method: 'X-ray', resolution: 1.74 },
    });
  });
  it('describes DNA', async () => {
    const structure = await loadFixture('1bna');
    const summary = summarize(structure, classifyAtoms(structure));
    expect(summary).toMatchObject({ residues: 24, chains: ['A', 'B'], ligands: [] });
  });
  it('puts every atom in exactly one class', async () => {
    const structure = await loadFixture('4hhb');
    const sizes = Object.values(classifyAtoms(structure)).map((atoms) => Atoms.size(atoms));
    expect(sizes.reduce((a, b) => a + b)).toBe(structure.elementCount);
  });
  it('softens titles written in capitals', () => {
    expect(sentenceCase('CRYSTAL STRUCTURE')).toBe('Crystal structure');
    expect(sentenceCase('Structure of GFP')).toBe('Structure of GFP');
  });
});
