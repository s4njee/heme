import { ArrayTrajectory } from 'molstar/lib/mol-model/structure/trajectory';
import { Structure } from 'molstar/lib/mol-model/structure';
import { describe, expect, it } from 'vitest';
import { copyModel, copyTrajectory, remaining } from '../../src/engine/molstar/render/copies';
import { Atoms, classifyAtoms } from '../../src/engine/molstar/structure/atoms';
import { matchAtoms } from '../../src/engine/molstar/structure/carry-over';
import { select } from '../../src/engine/molstar/structure/evaluate';
import { experimentOf, experimentOfPdb } from '../../src/engine/molstar/structure/experiment';
import {
  carryFlags,
  type Flags,
  flaggedIn,
  flagsOf,
} from '../../src/engine/molstar/structure/flags';
import {
  applyLabels,
  carryLabels,
  labelledIn,
  labelOf,
} from '../../src/engine/molstar/structure/labels';
import { describeParts, partsOf } from '../../src/engine/molstar/structure/parts';
import { summarize } from '../../src/engine/molstar/structure/summary';
import { loadAssembly, loadFixture, loadModels, selectIn } from './load-fixture';

const count = (structure: Structure, expression: string) =>
  Atoms.size(selectIn(structure, expression));
const keep = (structure: Structure, expression: string) =>
  remaining(structure, flagsOf(selectIn(structure, expression)));

describe('what is left of an object', () => {
  it('has only the atoms that were kept, and is a molecule of its own', async () => {
    const whole = await loadFixture('4hhb');
    const chain = keep(whole, 'chain A and not solvent');
    expect(chain.elementCount).toBe(1069 + 43);
    expect(count(chain, 'resn HEM')).toBe(43);
    expect(count(chain, 'chain B')).toBe(0);
    // Surfaces look at the root to decide where to close.
    expect(chain.root).toBe(chain);
    const summary = summarize(chain, classifyAtoms(chain), false);
    expect(summary).toMatchObject({ chains: ['A'], residues: 141, ligands: ['HEM'], waters: 0 });
    // The bonds inside it are as they were.
    expect(count(chain, 'bymolecule resi 1')).toBe(1069);
  });

  it('can differ between the copies of an assembly', async () => {
    const [insulin] = await loadModels('4ins');
    const hexamer = await loadAssembly(insulin!, '3');
    const part = keep(hexamer, 'copy 1 or (copy 2 and chain B) or (copy 3 and name CA)');
    expect(count(part, 'copy 1')).toBe(count(hexamer, 'copy 1'));
    expect(count(part, 'copy 2')).toBe(count(hexamer, 'copy 2 and chain B'));
    expect(count(part, 'copy 3')).toBe(count(hexamer, 'copy 3 and name CA'));
    // Mol* draws units with one invariant id as copies of each other.
    const alike = new Map<number, number>();
    for (const { invariantId, elements } of part.units) {
      expect(alike.get(invariantId) ?? elements.length).toBe(elements.length);
      alike.set(invariantId, elements.length);
    }
  });

  it('is the same in another state, and in all copies of another assembly', async () => {
    const [first, second] = await loadModels('1d3z');
    const from = Structure.ofModel(first!);
    const flags = flagsOf(selectIn(from, 'not hydrogens'));
    const to = Structure.ofModel(second!);
    const matches = matchAtoms(first!, second!)!;
    const there = remaining(to, carryFlags(flags, matches, to, true));
    expect(count(there, 'hydrogens')).toBe(0);
    expect(there.elementCount).toBe(Atoms.size(flaggedIn(from, flags)));

    const [insulin] = await loadModels('4ins');
    const single = Structure.ofModel(insulin!);
    const hexamer = await loadAssembly(insulin!, '3');
    const same = matchAtoms(insulin!, insulin!)!;
    const one: Flags = flagsOf(selectIn(single, 'chain B'));
    const three = flaggedIn(hexamer, carryFlags(one, same, hexamer, false));
    expect(Atoms.size(three)).toBe(3 * Atoms.size(flaggedIn(single, one)));
  });

  it('knows whether it still has hydrogens', async () => {
    const [model] = await loadModels('1d3z');
    const heavy = keep(Structure.ofModel(model!), 'not hydrogens');
    expect(summarize(heavy, classifyAtoms(heavy), false).hydrogens).toBe(false);
  });
});

describe('copies', () => {
  it('share what is in the file, but not their identity', async () => {
    const [model] = await loadModels('1crn');
    const copy = copyModel(model!);
    expect(copy.id).not.toBe(model!.id);
    expect(copy.atomicHierarchy).toBe(model!.atomicHierarchy);
    const [a, b] = [Structure.ofModel(model!), Structure.ofModel(copy)];
    applyLabels(selectIn(a, 'name CA'), [{ property: 'resi' }], 'a');
    expect([...labelledIn(b.model)]).toEqual([]);
    expect(matchAtoms(model!, copy)).toHaveLength(327);
  });

  it('have all states, or one', async () => {
    const original = new ArrayTrajectory(await loadModels('1d3z'));
    const all = copyTrajectory(original);
    expect(all.frameCount).toBe(10);
    expect(all.getFrameAtIndex(3)).toBe(all.getFrameAtIndex(3));
    expect(all.getFrameAtIndex(3)).not.toBe(original.getFrameAtIndex(3));
    const fourth = copyTrajectory(original, 4);
    expect(fourth.frameCount).toBe(1);
    expect(fourth.getFrameAtIndex(0)).toMatchObject({ modelNum: 4 });
  });
});

describe('the parts of an object', () => {
  it('are listed chain by chain, with what selects them', async () => {
    const structure = await loadFixture('4hhb');
    const parts = partsOf(structure, classifyAtoms(structure));
    const chains = describeParts(parts, [selectIn(structure, 'polymer or (chain B and organic)')]);
    expect(chains.map(({ id }) => id)).toEqual(['A', 'B', 'C', 'D']);
    expect(chains[1]!.parts).toEqual([
      {
        kind: 'polymer',
        label: 'Protein',
        residues: 146,
        selection: 'chain B and polymer',
        shown: true,
      },
      { kind: 'ligand', label: 'HEM', residues: 1, selection: 'chain B and resn HEM', shown: true },
      expect.objectContaining({ label: 'PO4', selection: 'chain B and resn PO4', shown: false }),
      {
        kind: 'water',
        label: 'Water',
        residues: 57,
        selection: 'chain B and solvent',
        shown: false,
      },
    ]);
    // Together they are everything, once.
    const sizes = chains.flatMap(({ parts }) =>
      parts.map(({ selection }) => count(structure, selection)),
    );
    expect(sizes.reduce((a, b) => a + b)).toBe(4779);
  });

  it('count once in an assembly, and tell DNA from protein', async () => {
    const [insulin] = await loadModels('4ins');
    const hexamer = await loadAssembly(insulin!, '3');
    const [chain] = describeParts(partsOf(hexamer, classifyAtoms(hexamer)), []);
    expect(chain!.parts[0]).toMatchObject({ label: 'Protein', residues: 21 });
    const dna = await loadFixture('1bna');
    expect(describeParts(partsOf(dna, classifyAtoms(dna)), [])[0]!.parts[0]).toMatchObject({
      label: 'DNA',
      residues: 12,
    });
  });
});

describe('experiments', () => {
  it('are named briefly', async () => {
    const method = async (id: string) => experimentOf((await loadModels(id))[0]!);
    expect(await method('4hhb')).toEqual({ method: 'X-ray', resolution: 1.74 });
    expect(await method('1d3z')).toEqual({ method: 'NMR', resolution: null });
  });
  it('are read from PDB files', () => {
    const lines = [
      'HEADER    OXYGEN TRANSPORT',
      'EXPDTA    ELECTRON MICROSCOPY',
      'REMARK   2 RESOLUTION.    3.20 ANGSTROMS.',
    ];
    expect(experimentOfPdb(lines.join('\n'))).toEqual({ method: 'Cryo-EM', resolution: 3.2 });
    expect(experimentOfPdb('ATOM')).toBeNull();
  });
});

describe('labels', () => {
  const textsOf = (structure: Structure) =>
    [...labelledIn(structure.model)].map((atom) => labelOf(structure.model, atom)!.text);

  it('are written once for what a residue or chain shares', async () => {
    const structure = await loadFixture('4hhb');
    const residue = [{ property: 'resn' }, { text: ' ' }, { property: 'resi' }] as const;
    expect(applyLabels(selectIn(structure, 'chain A and resi 87+142'), residue, 'x')).toBe(2);
    expect(textsOf(structure).sort()).toEqual(['HEM 142', 'HIS 87']);
    // On the atom that the cartoon passes through.
    const alpha = Atoms.getFirstLocation(selectIn(structure, 'chain A and resi 87 and name CA'))!;
    expect(labelOf(structure.model, alpha.element)?.text).toBe('HIS 87');

    expect(applyLabels(Atoms.all(structure), [], 'x')).toBe(0);
    expect(applyLabels(selectIn(structure, 'polymer'), [{ property: 'chain' }], 'x')).toBe(4);
    applyLabels(Atoms.all(structure), [], 'x');
    expect(applyLabels(selectIn(structure, 'resn PO4'), [{ property: 'name' }], 'x')).toBe(2);
  });

  it('are on each copy, whichever was asked for, and move to other states', async () => {
    const [insulin] = await loadModels('4ins');
    const hexamer = await loadAssembly(insulin!, '3');
    const third = select('copy 3 and chain B and name CA', [
      { name: 'x', structure: hexamer, enabled: true, states: 1, shown: () => [] },
    ])[0]!;
    expect(applyLabels(third, [{ property: 'resi' }], 'x')).toBe(30);

    const [first, second] = await loadModels('1d3z');
    applyLabels(selectIn(Structure.ofModel(first!), 'resi 48'), [{ property: 'resn' }], 'x');
    carryLabels(first!, second!, matchAtoms(first!, second!)!);
    expect(textsOf(Structure.ofModel(second!))).toEqual(['LYS']);
  });
});
