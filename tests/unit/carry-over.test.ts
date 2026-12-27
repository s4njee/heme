import { describe, expect, it } from 'vitest';
import { type Model, Structure } from 'molstar/lib/mol-model/structure';
import type { Representation } from '../../src/engine';
import { assembliesOf } from '../../src/engine/molstar/structure/assemblies';
import { Atoms, classifyAtoms } from '../../src/engine/molstar/structure/atoms';
import {
  atomsFlagged,
  carryShown,
  matchAtoms,
  shownIn,
} from '../../src/engine/molstar/structure/carry-over';
import { summarize, titleOfPdb } from '../../src/engine/molstar/structure/summary';
import { loadAssembly, loadFixture, loadModels, selectIn } from './load-fixture';

const modelOf = (structure: Structure): Model => structure.models[0]!;

describe('assemblies', () => {
  it('are offered only when they differ from what the file lists', async () => {
    expect(assembliesOf(modelOf(await loadFixture('4hhb')))).toEqual([]);
    expect(assembliesOf(modelOf(await loadFixture('1bna')))).toEqual([]);
    const insulin = assembliesOf(modelOf(await loadFixture('4ins')));
    expect(insulin).toHaveLength(6);
    expect(insulin.at(-1)).toMatchObject({ form: expect.stringMatching(/mer/) });
  });

  it('count every copy of a chain', async () => {
    const structure = await loadFixture('4ins');
    // Three copies of the four chains around a threefold axis.
    const hexamer = await loadAssembly(modelOf(structure), '3');
    const summary = summarize(hexamer, classifyAtoms(hexamer));
    expect(Atoms.size(selectIn(hexamer, 'polymer'))).toBe(
      3 * Atoms.size(selectIn(structure, 'polymer')),
    );
    expect(summary).toMatchObject({ chains: ['A', 'B', 'C', 'D'], chainCount: 12 });
    expect(Atoms.size(selectIn(hexamer, 'chain A and name CA'))).toBe(3 * 21);
  });
});

describe('what is shown', () => {
  it('moves to the same atoms of another state', async () => {
    const [first, , third] = await loadModels('1d3z');
    const structure = Structure.ofModel(first!);
    const layers: [Representation, Atoms][] = [['sticks', selectIn(structure, 'resi 48')]];
    const matches = matchAtoms(first!, third!)!;
    const shown = carryShown(shownIn(structure, layers, new Map()), matches);
    const other = Structure.ofModel(third!);
    const moved = atomsFlagged(other, shown.get('sticks')!);
    expect(Atoms.size(moved)).toBeGreaterThan(0);
    expect(Atoms.areEqual(moved, selectIn(other, 'resi 48'))).toBe(true);
  });

  it('pairs atoms by name when the models list different ones', async () => {
    const [hemoglobin, lysozyme] = await Promise.all(['4hhb', '1lyz'].map((id) => loadFixture(id)));
    const same = matchAtoms(modelOf(await loadFixture('4hhb')), modelOf(hemoglobin!))!;
    expect(same.every((match, atom) => match === atom)).toBe(true);
    expect(matchAtoms(modelOf(hemoglobin!), modelOf(lysozyme!))).toBeNull();
  });

  it('comes back for atoms that an assembly left out', async () => {
    const whole = await loadFixture('4ins');
    const model = modelOf(whole);
    const partId = '1'; // chains A and B
    const part = await loadAssembly(model, partId);
    expect(Atoms.isEmpty(selectIn(part, 'chain D'))).toBe(true);

    const drawn = selectIn(whole, 'polymer and not chain C');
    const before = shownIn(whole, [['cartoon', drawn]], new Map());
    // In the assembly, chain A is hidden; meanwhile C and D can't be seen.
    const inPart = selectIn(part, 'polymer and not chain A');
    const after = shownIn(part, [['cartoon', inPart]], before);
    const back = atomsFlagged(whole, after.get('cartoon')!);
    expect(Atoms.areEqual(back, selectIn(whole, 'polymer and chain B+D'))).toBe(true);
  });
});

it('reads the title of a PDB file over several lines', () => {
  const file = [
    'HEADER    OXYGEN TRANSPORT                        07-MAR-84   4HHB              ',
    'TITLE     THE CRYSTAL STRUCTURE OF HUMAN DEOXYHAEMOGLOBIN AT 1.74 ANGSTROMS     ',
    'TITLE    2 RESOLUTION                                                           ',
    'COMPND    MOL_ID: 1;                                                            ',
  ].join('\n');
  expect(titleOfPdb(file)).toBe(
    'The crystal structure of human deoxyhaemoglobin at 1.74 angstroms resolution',
  );
  expect(titleOfPdb('ATOM')).toBe('');
});
