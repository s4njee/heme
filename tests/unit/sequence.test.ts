import { trajectoryFromPDB } from 'molstar/lib/mol-model-formats/structure/pdb';
import { parsePDB } from 'molstar/lib/mol-io/reader/pdb/parser';
import { Structure } from 'molstar/lib/mol-model/structure';
import { Task } from 'molstar/lib/mol-task';
import { describe, expect, it } from 'vitest';
import type { SequenceChain, SequenceResidue } from '../../src/engine';
import { remaining } from '../../src/engine/molstar/render/copies';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { apply } from '../../src/engine/molstar/structure/colors';
import { flagsOf } from '../../src/engine/molstar/structure/flags';
import { preparePaint } from '../../src/engine/molstar/structure/schemes';
import {
  isSameSequence,
  lookOf,
  type Sequences,
  sequencesOf,
} from '../../src/engine/molstar/structure/sequence';
import { expressionForResidues } from '../../src/selection/residues';
import { selecting } from '../../src/state/picking';
import {
  findMotif,
  isNumbered,
  layOut,
  layOutBar,
  motifFor,
  residueAt,
  toFasta,
} from '../../src/state/sequence';
import { MOLECULE_PALETTE, readable } from '../../src/ui/theme/molecule-colors';
import { loadAssembly, loadFixture, loadModels, selectIn } from './load-fixture';

const codes = ({ residues }: SequenceChain) => residues.map(({ code }) => code).join('');
const chainOf = ({ chains }: Sequences, id: string) => chains.find((chain) => chain.id === id)!;

/** One alpha carbon for each residue, 3.8 Å apart unless `x` says otherwise. */
function pdb(residues: readonly [name: string, number: string, x?: number][], header = ''): string {
  const lines = residues.map(([name, number, x], i) => {
    const [, digits, insertion = ''] = /^(-?\d+)([A-Z]?)$/.exec(number)!;
    const record = name === 'MSE' ? 'HETATM' : 'ATOM  ';
    const at = (x ?? i * 3.8).toFixed(3).padStart(8);
    return `${record}${String(i + 1).padStart(5)}  CA  ${name.padStart(3)} A${digits!.padStart(4)}${insertion.padEnd(1)}   ${at}   0.000   0.000  1.00 10.00           C  `;
  });
  return `${header}${lines.join('\n')}\nEND\n`;
}

async function readPdb(text: string): Promise<Structure> {
  const parsed = await parsePDB(text, 'x').run();
  if (parsed.isError) throw new Error(parsed.message);
  const frame = (await trajectoryFromPDB(parsed.result).run()).getFrameAtIndex(0);
  return Structure.ofModel(Task.is(frame) ? await frame.run() : frame);
}

describe('sequences', () => {
  it('list each chain, with its ligands and ions but no water', async () => {
    const sequences = sequencesOf(await loadFixture('4hhb'));
    expect(sequences.chains.map(({ id }) => id)).toEqual(['A', 'B', 'C', 'D']);
    const [a, b] = sequences.chains as [SequenceChain, SequenceChain];
    expect(a).toMatchObject({
      type: 'protein',
      polymer: 141,
      description: 'Hemoglobin subunit alpha',
    });
    expect(codes(a)).toMatch(/^VLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHF/);
    expect(a.residues[86]).toMatchObject({ code: 'H', name: 'HIS', number: '87', kind: 'residue' });
    expect(a.residues.slice(141)).toMatchObject([{ name: 'HEM', number: '142', kind: 'ligand' }]);
    expect(b.residues.slice(146).map(({ name, kind }) => [name, kind])).toEqual([
      ['HEM', 'ligand'],
      ['PO4', 'ion'],
    ]);
  });

  it('list a chain once, however many copies an assembly has', async () => {
    const [insulin] = await loadModels('4ins');
    const hexamer = await loadAssembly(insulin!, '3');
    const chain = sequencesOf(hexamer).chains[0]!;
    expect(codes(chain).slice(0, chain.polymer)).toBe('GIVEQCCTSICSLYQLENYCN');
  });

  it('have the letters of DNA', async () => {
    const [chain] = sequencesOf(await loadFixture('1bna')).chains;
    expect(chain).toMatchObject({ type: 'dna', polymer: 12 });
    expect(codes(chain!)).toBe('CGCGAATTCGCG');
    expect(chain!.residues[0]).toMatchObject({ name: 'DC', kind: 'residue' });
  });

  it('show modified residues and those that weren’t seen', async () => {
    const studied = ['GLY', 'SER', 'MSE', 'ALA', 'LYS', 'TRP', 'VAL', 'GLU'];
    const header = `SEQRES   1 A    8  ${studied.join(' ')}\n`;
    const structure = await readPdb(
      pdb(
        [
          ['MSE', '3'],
          ['ALA', '4'],
          ['VAL', '7', 15],
          ['GLU', '8', 19],
        ],
        header,
      ),
    );
    const [chain] = sequencesOf(structure).chains;
    expect(codes(chain!)).toBe('GSMAKWVE');
    expect(chain!.residues.map(({ kind }) => kind)).toEqual([
      'missing',
      'missing',
      'modified',
      'residue',
      'missing',
      'missing',
      'residue',
      'residue',
    ]);
    expect(chain!.residues.map(({ number }) => number).join(' ')).toBe('1 2 3 4 5 6 7 8');
    expect(chain!.residues[2]).toMatchObject({ name: 'MSE', parent: 'MET' });
  });

  it('show a gap without a sequence to go by, but only where the chain is broken', async () => {
    const structure = await readPdb(
      pdb([
        ['GLY', '1'],
        ['ALA', '2'],
        ['SER', '5', 14],
        ['LYS', '9', 17.8],
      ]),
    );
    const [chain] = sequencesOf(structure).chains;
    expect(codes(chain!)).toBe('GA--SK');
    expect(chain!.residues.map(({ number }) => number).join(' ')).toBe('1 2 3 4 5 9');
  });

  it('leave out what was removed', async () => {
    const whole = await loadFixture('4hhb');
    const some = selectIn(whole, 'chain A and polymer and not resi 10-20');
    const { chains } = sequencesOf(remaining(whole, flagsOf(some)));
    expect(chains).toHaveLength(1);
    expect(chains[0]!.residues).toHaveLength(130);
    expect(chains[0]!.residues[9]!.number).toBe('21');
  });

  it('are the same in every state', async () => {
    const [first, second] = (await loadModels('1d3z')).map(
      (model) => sequencesOf(Structure.ofModel(model)).chains[0]!,
    );
    expect(isSameSequence(first!, second!)).toBe(true);
    const shorter = { ...second!, residues: second!.residues.slice(1) };
    expect(isSameSequence(first!, shorter)).toBe(false);
  });

  it('look like the 3D view', async () => {
    const structure = await loadFixture('4hhb');
    const sequences = sequencesOf(structure);
    const chain = chainOf(sequences, 'A');
    const paint = preparePaint({ kind: 'uniform', color: 0x123456 }, [], {
      palette: MOLECULE_PALETTE,
      potentials: new Map(),
    });
    apply(paint, selectIn(structure, 'chain A and resi 10 and name CA'));
    const flags = flagsOf(selectIn(structure, 'chain A and resi 87 and name NE2 or resn HEM'));
    const look = lookOf(sequences, chain, flags);
    expect(look.colors[9]).toBe(0x123456);
    expect(look.colors[10]).not.toBe(0x123456);
    expect([...look.selected].flatMap((flag, i) => (flag ? i : []))).toEqual([86, 141]);
    expect(look.secondary).toHaveLength(141);
    const helical = selectIn(structure, 'chain A and ss H and name CA');
    expect([...look.secondary].filter((one) => one === 'H')).toHaveLength(Atoms.size(helical));
  });
});

const residue = (number: string, kind: SequenceResidue['kind'] = 'residue'): SequenceResidue => ({
  code: 'A',
  name: 'ALA',
  number,
  kind,
  start: 0,
  end: 1,
});
const made = (numbers: string, ligands = ''): SequenceChain => {
  const polymer = numbers.split(' ').map((number) => {
    return number.startsWith('?') ? residue(number.slice(1), 'missing') : residue(number);
  });
  const others = ligands.split(' ').filter(Boolean);
  return {
    id: 'A',
    type: 'protein',
    description: '',
    polymer: polymer.length,
    residues: [...polymer, ...others.map((number) => residue(number, 'ligand'))],
  };
};

describe('selections from the sequence', () => {
  it.each([
    ['1 2 3 4 5', '', [1], 'resi 2'],
    ['1 2 3 4 5', '', [1, 2], 'resi 2+3'],
    ['1 2 3 4 5', '', [1, 2, 3], 'polymer and resi 2-4'],
    ['1 2 3 4 5', '', [0, 1, 2, 3, 4], 'polymer'],
    ['1 2 3 4 5 6 7', '', [0, 1, 2, 6], 'polymer and resi 1-3+7'],
    // 52A lies within 51-53, so it has to be chosen too.
    ['51 52 52A 53 54', '', [0, 1, 3], 'resi 51+52+53'],
    ['51 52 52A 53 54', '', [0, 1, 2, 3], 'polymer and resi 51-53'],
    ['-2 -1 0 1 2', '', [0, 1, 2], 'polymer and resi \\-2-0'],
    ['1 2 ?3 4 5 6', '', [1, 2, 3, 4], 'polymer and resi 2-5'],
    ['1 2 3', '9', [3], 'resi 9'],
    ['1 2 3 4', '9 8', [0, 1, 2, 4, 5], '(polymer and resi 1-3 or resi 9+8)'],
  ])('%s with %s, places %j', (numbers, ligands, places, expected) => {
    const chain = made(numbers, ligands);
    expect(expressionForResidues('x', chain, places)).toBe(`x and chain A and ${expected}`);
  });

  it('are nothing where nothing was seen', () => {
    expect(expressionForResidues('x', made('1 ?2 3'), [1])).toBeNull();
  });

  it('pick exactly those residues', async () => {
    const structure = await loadFixture('4hhb');
    const chain = sequencesOf(structure).chains[1]!;
    const sizeOf = (places: number[]) =>
      places.reduce((sum, i) => sum + chain.residues[i]!.end - chain.residues[i]!.start, 0);
    for (const step of [1, 2, 3, 7]) {
      // Runs of different lengths, to the ligands at the end.
      const places = chain.residues.flatMap((_, i) => (i % (step * 4) < step * 3 ? i : []));
      const atoms = selectIn(structure, expressionForResidues('4hhb', chain, places)!);
      expect(Atoms.size(atoms)).toBe(sizeOf(places));
    }
  });

  it('replace, add or take away', () => {
    const active = [{ name: 'sele', active: true, atoms: 1, residues: 1, chains: 1 }];
    const text = (extend: boolean, selected: boolean, mouseMode: 'simple' | 'pymol' = 'simple') =>
      selecting('x', { extend, selected }, { mouseMode }, active).args;
    expect(text(false, true)).toEqual({ name: 'sele', selection: 'x' });
    expect(text(true, false)).toEqual({ name: 'sele', selection: 'sele or (x)' });
    expect(text(true, true)).toEqual({ name: 'sele', selection: 'sele and not (x)' });
    expect(text(false, false, 'pymol')).toEqual({ name: 'sele', selection: 'sele or (x)' });
  });
});

describe('the sequence strip', () => {
  it('finds the residue at a place', () => {
    const chain = made('1 2 3 4', '9');
    const layout = layOut(chain, 'one');
    const at = (x: number) => residueAt(layout, x);
    expect([-1, 0, 9.9, 10, 39].map(at)).toEqual([-1, 0, 0, 1, 3]);
    // Between the chain and its ligand, and after everything.
    expect([45, 60, 500].map(at)).toEqual([-1, 4, -1]);
    expect([-20, 45, 500].map((x) => residueAt(layout, x, true))).toEqual([0, 3, 4]);
    expect(residueAt(layOutBar(chain, 8, 80), 25)).toBe(2);
    expect(residueAt(layOut(made('1', ''), 'three'), 31)).toBe(0);
  });

  it('numbers every tenth residue, and the first unless that is too close', () => {
    const numbered = (numbers: string) => {
      const chain = made(numbers);
      return chain.residues.flatMap(({ number }, i) => (isNumbered(chain, i) ? number : []));
    };
    expect(numbered('5 6 7 8 9 10 11')).toEqual(['5', '10']);
    expect(numbered('8 9 10 11 20 20A')).toEqual(['10', '20']);
    expect(numbered('-10 -9')).toEqual(['-10']);
  });

  it('finds motifs, also where they overlap', () => {
    const chain = { ...made('1 2 3 4 5 6 7 8'), polymer: 8 };
    const write = (text: string) => ({
      ...chain,
      residues: chain.residues.map((one, i) => ({ ...one, code: text[i]! })),
    });
    const find = (text: string, motif: string) =>
      findMotif(write(text), motifFor(motif)!).map(({ from, to }) => `${from}-${to}`);
    expect(find('ANNTSAPN', 'N[^P][ST]')).toEqual(['1-3', '2-4']);
    expect(find('AAAGGAAG', 'a+')).toEqual(['0-2', '5-6']);
    expect(find('AAAGGAAG', 'G G')).toEqual(['3-4']);
    expect(find('AAAGGAAG', 'x*')).toEqual([]);
    expect(motifFor('N[^P')).toBeNull();
  });

  it('copies FASTA in lines of 80', () => {
    const numbers = Array.from({ length: 100 }, (_, i) => String(i + 1)).join(' ');
    const chain = { ...made(numbers, '200'), description: 'Alanines' };
    const text = `>x_A Alanines\n${'A'.repeat(80)}\n${'A'.repeat(20)}\n`;
    expect(toFasta('x', chain)).toBe(text);
  });

  it('keeps colours readable on the panel', () => {
    expect(readable(0xfafafa)).toBe('rgb(250 250 250)');
    expect(readable(0x000000)).toMatch(/^rgb\((\d+) \1 \1\)$/);
    const [r, , b] = readable(0x0000ff).match(/\d+/g)!.map(Number) as [number, number, number];
    expect(b).toBe(255);
    expect(r).toBeGreaterThan(60);
  });
});
