import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { type Model, Structure } from 'molstar/lib/mol-model/structure';
import { beforeAll, describe, expect, it } from 'vitest';
import { tableOf } from '../../src/analysis/tables';
import { CommandBus } from '../../src/commands/bus';
import type { ComparisonSummary, ObjectSummary, SequenceChain } from '../../src/engine';
import { copyModel } from '../../src/engine/molstar/render/copies';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import {
  carryComparison,
  compared,
  deviationsOf,
  summaryOf,
} from '../../src/engine/molstar/structure/comparison';
import { composed, fitFrames, fluctuationsIn } from '../../src/engine/molstar/structure/ensemble';
import { preparePaint } from '../../src/engine/molstar/structure/schemes';
import { sequencesOf } from '../../src/engine/molstar/structure/sequence';
import {
  fitBySequence,
  fitByStructure,
  fitInOrder,
} from '../../src/engine/molstar/structure/superposition';
import { fittableIn, fittingOf } from '../../src/state/analysis';
import { alignChains, layOut } from '../../src/state/sequence';
import { MOLECULE_PALETTE } from '../../src/ui/theme/molecule-colors';
import { fakeContext } from './fake-context';
import { loadFixture, loadModels, selectIn } from './load-fixture';

let hemoglobin: Structure;
let ubiquitin: Model[];
beforeAll(async () => {
  [hemoglobin, ubiquitin] = await Promise.all([loadFixture('4hhb'), loadModels('1d3z')]);
});
const chain = (id: string, more = ''): Atoms => selectIn(hemoglobin, `chain ${id}${more}`);
const USUAL = { cutoff: 2, cycles: 5 };

/** Beta on alpha, with beta as an object of its own that lies where it was put. */
function betaOnAlpha() {
  const { matrix, result, matched } = fitBySequence(chain('B'), chain('A'), USUAL);
  const comparison = compared({ by: 'sequence', mobile: 2, target: 1, result }, matched);
  const beta = Structure.transform(Structure.ofModel(copyModel(hemoglobin.model)), matrix);
  const subjects = [
    { id: 1, name: '4hhb', structure: hemoglobin },
    { id: 2, name: 'beta', structure: beta },
  ];
  return { comparison, subjects, beta };
}

describe('what was aligned', () => {
  it('pairs residues, and tells how far partners are from each other now', () => {
    const { comparison, subjects } = betaOnAlpha();
    const summary = summaryOf(comparison, subjects)!;
    expect(summary).toMatchObject({ by: 'sequence', mobile: 'beta', target: '4hhb' });
    expect(summary.pairs.length).toBeGreaterThan(130);
    // The histidine that holds the iron: 92 in beta, 87 in alpha.
    const histidine = summary.pairs.find(({ target }) => target.residueNumber === '87')!;
    expect(histidine.mobile).toMatchObject({ object: 'beta', chain: 'B', residueNumber: '92' });
    expect(histidine.identical).toBe(true);
    expect(histidine.distance).toBeLessThan(1.5);
    const same = summary.pairs.filter(({ identical }) => identical).length;
    expect(same / summary.pairs.length).toBeCloseTo(0.45, 1);
    // Before beta was moved, they were far apart.
    const before = summaryOf(comparison, [
      subjects[0]!,
      { ...subjects[1]!, structure: hemoglobin },
    ])!;
    expect(before.pairs[80]!.distance).toBeGreaterThan(10);
  });
  it('pairs relatives by which amino acids are alike, not only by the same ones', () => {
    const { matched } = fitBySequence(chain('B'), chain('A'), USUAL);
    // The usual alignment of the globins: a gap after residue 18 of beta, and the D helix of beta
    // that alpha lacks.
    const partner = (number: string) =>
      matched.find(({ target }) => target.ref.residueNumber === number)?.mobile.ref.residueNumber;
    expect(['14', '37', '58', '87', '95', '126', '141'].map(partner)).toEqual([
      '15',
      '36',
      '63',
      '92',
      '100',
      '131',
      '146',
    ]);
  });
  it('is gone once one of the two is', () => {
    const { comparison, subjects } = betaOnAlpha();
    expect(summaryOf(comparison, subjects.slice(0, 1))).toBeNull();
    expect(carryComparison(comparison, 2, null)).toBeNull();
    expect(carryComparison(comparison, 3, null)).toBe(comparison);
    expect(carryComparison(null, 1, null)).toBeNull();
  });
  it('follows atoms that get other numbers, and drops those that were removed', () => {
    const { comparison } = betaOnAlpha();
    const count = hemoglobin.model.atomicHierarchy.atoms._rowCount;
    // The first hundred atoms are gone, and the others have moved up.
    const matches = Int32Array.from({ length: count - 100 }, (_, i) => i + 100);
    const carried = carryComparison(comparison, 1, matches)!;
    expect(carried.pairs.length).toBeLessThan(comparison.pairs.length);
    const last = (one: typeof comparison) => one.pairs.at(-1)!;
    expect(last(carried).target.atom).toBe(last(comparison).target.atom - 100);
    expect(last(carried).mobile).toEqual(last(comparison).mobile);
  });
  it('colours residues by the distance to their partner, and greys the rest', () => {
    const { comparison, subjects, beta } = betaOnAlpha();
    const deviations = deviationsOf(comparison, subjects);
    expect(deviations.size).toBe(2);
    const paint = preparePaint(
      { kind: 'deviation' },
      [{ object: '4hhb', states: 1, state: 1, atoms: chain('A') }] as never,
      { palette: MOLECULE_PALETTE, deviations } as never,
    );
    const colorAt = (atoms: Atoms) => {
      let color: number | null | undefined;
      Atoms.forEachLocation(atoms, (location) => {
        color ??= paint.color(location);
      });
      return color;
    };
    const grey = MOLECULE_PALETTE.charge.neutral;
    expect(colorAt(chain('A', ' and resi 87'))).not.toBe(grey);
    expect(colorAt(chain('C', ' and resi 87'))).toBe(grey);
    expect(colorAt(chain('A', ' and resn HEM'))).toBeNull();
    expect(deviations.get(beta.model)!.some((value) => value > 0)).toBe(true);
  });
  it('has the score of the shorter one, whichever of the two moves', () => {
    const whole = selectIn(hemoglobin, 'polymer');
    expect(fitByStructure(chain('B'), whole).result.score).toBeGreaterThan(0.9);
    expect(fitByStructure(whole, chain('B')).result.score).toBeGreaterThan(0.9);
  });
});

describe('pairs of atoms', () => {
  const atoms = (id: string, residues: string) => chain(id, ` and name CA and resi ${residues}`);

  it('are fitted in the order of the file', () => {
    const { result, matrix } = fitInOrder([[atoms('B', '85-95'), atoms('A', '80-90')]]);
    expect(result).toMatchObject({ atoms: 11, rejected: 0 });
    expect(result.rmsd).toBeLessThan(1);
    expect(Mat4.isRotationAndTranslation(matrix, 1e-4)).toBe(true);
  });
  it('can come from several selections', () => {
    const { result } = fitInOrder([
      [atoms('C', '10'), atoms('A', '10')],
      [atoms('C', '50'), atoms('A', '50')],
      [atoms('C', '90+91'), atoms('A', '90+91')],
    ]);
    expect(result.atoms).toBe(4);
    expect(result.rmsd).toBeLessThan(0.5);
  });
  it('that are the same fit without any error', () => {
    const { result } = fitInOrder([[atoms('A', '1-141'), atoms('A', '1-141')]]);
    expect(result.rmsd).toBeLessThan(1e-3);
  });
  it('have to be as many on both sides, and enough', () => {
    expect(() => fitInOrder([[atoms('B', '85-95'), atoms('A', '80-89')]])).toThrow('11 and 10');
    expect(() =>
      fitInOrder([
        [atoms('B', '1-5'), atoms('A', '1-5')],
        [atoms('B', '7'), atoms('A', '7-8')],
      ]),
    ).toThrow('In pair 2, the selections have 1 and 2 atoms');
    expect(() => fitInOrder([[atoms('B', '1'), atoms('A', '1')]])).toThrow('too few');
  });
});

describe('ensembles', () => {
  const traces = (from: number, to: number) => {
    const { label_atom_id: names } = ubiquitin[0]!.atomicHierarchy.atoms;
    const all = Array.from({ length: names.rowCount }, (_, i) => i);
    return all.filter((atom) => names.value(atom) === 'CA').slice(from - 1, to);
  };

  it('are laid over one of their states by a core', () => {
    const { poses, fit } = fitFrames(ubiquitin, ubiquitin[0]!, traces(1, 70), 3);
    expect(fit).toMatchObject({ atoms: 70, reference: 3 });
    expect(fit.rmsds).toHaveLength(10);
    expect(fit.rmsds[2]).toBe(0);
    expect(Math.max(...fit.rmsds)).toBeLessThan(0.5);
    // The one that the others are laid over stays.
    expect(poses.has(3)).toBe(false);
    expect(poses.size).toBe(9);
  });
  it('have a flexible tail in ubiquitin, and a core that hardly moves', () => {
    const { poses } = fitFrames(ubiquitin, ubiquitin[0]!, traces(1, 70), 1);
    const found = fluctuationsIn(ubiquitin, poses, ubiquitin[0]!, traces(1, 76));
    expect(Math.max(...found.slice(0, 69))).toBeLessThan(0.7);
    expect(found[75]).toBeGreaterThan(3);
  });
  it('fluctuate less once a state that was elsewhere is put back', () => {
    const away = Mat4.fromTranslation(Mat4(), Vec3.create(20, 0, 0));
    const { poses } = fitFrames(ubiquitin, ubiquitin[0]!, traces(1, 70), 1);
    const scattered = new Map(poses).set(2, Mat4.mul(Mat4(), away, poses.get(2)!));
    const mean = (poses: Parameters<typeof fluctuationsIn>[1]) => {
      const found = fluctuationsIn(ubiquitin, poses, ubiquitin[0]!, traces(1, 70));
      return found.reduce((sum, one) => sum + one, 0) / found.length;
    };
    // One of ten that is 20 Å away: the root of 0.1 × 0.9 × 20².
    expect(mean(scattered)).toBeCloseTo(6, 1);
    // The models in the file aren't laid over each other yet.
    expect(mean(poses)).toBeLessThan(0.2);
    expect(mean(undefined)).toBeGreaterThan(2 * mean(poses));
  });
  it('move together after each state was put in its place', () => {
    const matrix = Mat4.fromTranslation(Mat4(), Vec3.create(0, 5, 0));
    const pose = Mat4.fromTranslation(Mat4(), Vec3.create(1, 0, 0));
    expect(composed(null, undefined)).toBeNull();
    expect(composed(matrix, undefined)).toBe(matrix);
    const both = composed(matrix, pose)!;
    expect(Vec3.transformMat4(Vec3(), Vec3.create(0, 0, 0), both)).toEqual([1, 5, 0]);
  });
});

describe('aligned sequences', () => {
  const width = 10;

  it('stand under each other, with gaps where one lacks residues', () => {
    const { comparison, subjects } = betaOnAlpha();
    const summary = summaryOf(comparison, subjects)!;
    const { chains } = sequencesOf(hemoglobin);
    const rows = alignChains(summary, () => chains);
    expect(rows.map((row) => `${row.object}/${row.chain.id}`)).toEqual(['4hhb/A', 'beta/B']);
    const [alpha, beta] = rows as [(typeof rows)[0], (typeof rows)[0]];
    expect([alpha.isFirst, beta.isFirst]).toEqual([true, false]);
    // His 87 of alpha is above His 92 of beta, and both are shaded.
    expect(alpha.layout.starts[86]).toBe(beta.layout.starts[91]);
    expect([alpha.identical[86], beta.identical[91]]).toEqual([1, 1]);
    const lost = ({ gaps }: typeof alpha) =>
      gaps.reduce((sum, { left, right }) => sum + right - left, 0) / width;
    // Every column has a residue of one of them, or of both.
    expect(141 + lost(alpha)).toBe(146 + lost(beta));
    // Ligands come after the end of both.
    expect(alpha.layout.starts[141]).toBeGreaterThanOrEqual((141 + lost(alpha)) * width);
  });
  it('give each chain one partner, the one that it shares most with', () => {
    const residue = (code: string, start: number) =>
      ({
        code,
        name: code,
        number: String(start),
        kind: 'residue',
        start,
        end: start + 1,
      }) as const;
    const make = (id: string, from: number, codes: string): SequenceChain => ({
      id,
      type: 'protein',
      description: '',
      polymer: codes.length,
      residues: [...codes].map((code, i) => residue(code, from + i)),
    });
    const still = [make('A', 0, 'ACDE'), make('B', 4, 'GH')];
    const moving = [make('X', 0, 'ACDEGH')];
    const ref = (object: string, id: string, atom: number) => ({
      object,
      copy: null,
      chain: id,
      residueName: '',
      residueNumber: '',
      atom,
    });
    const pairs = [0, 1, 2, 3, 4, 5].map((i) => ({
      mobile: ref('m', 'X', i),
      target: ref('t', i < 4 ? 'A' : 'B', i),
      identical: true,
      distance: 0,
    }));
    const rows = alignChains({ mobile: 'm', target: 't', pairs }, (name) =>
      name === 't' ? still : moving,
    );
    expect(rows.map((row) => row.chain.id)).toEqual(['A', 'X']);
    expect(rows[0]!.gaps).toEqual([{ left: 40, right: 60 }]);
    expect(rows[1]!.gaps).toEqual([]);
    // Without gaps it is laid out as ever.
    expect([...rows[1]!.layout.starts]).toEqual([...layOut(moving[0]!, 'one').starts]);
    expect(alignChains({ mobile: 'm', target: 't', pairs: [] }, () => still)).toEqual([]);
  });
});

describe('choosing what to align', () => {
  const object = (name: string, ids: readonly string[], more = {}) =>
    ({
      name,
      enabled: true,
      parts: ids.map((id) => ({ id, selection: `chain ${id}`, parts: [{ kind: 'polymer' }] })),
      ...more,
    }) as unknown as ObjectSummary;
  const NOTHING = { mobile: '', target: '' };
  const chosen = (objects: readonly ObjectSummary[], wanted = NOTHING) => {
    const found = fittingOf(fittableIn(objects), wanted);
    return found && [found.mobile.selection, found.target.selection];
  };

  it('starts with what was opened last on what was there', () => {
    expect(chosen([object('a', ['A', 'B']), object('b', ['A'])])).toEqual(['b', 'a']);
    expect(chosen([object('a', ['A'])])).toBeNull();
    expect(chosen([])).toBeNull();
  });
  it('offers two chains of a single object', () => {
    expect(chosen([object('a', ['A', 'B'])])).toEqual(['a and chain B', 'a and chain A']);
  });
  it('keeps what was chosen for as long as it is there', () => {
    const objects = [object('a', ['A', 'B']), object('b', ['A'])];
    const wanted = { mobile: 'a and chain B', target: 'b' };
    expect(chosen(objects, wanted)).toEqual(['a and chain B', 'b']);
    expect(chosen(objects.slice(0, 1), wanted)).toEqual(['a and chain B', 'a and chain A']);
  });
  it('leaves out what is hidden or has no polymer', () => {
    const ligand = { parts: [{ id: 'A', selection: 'chain A', parts: [{ kind: 'ligand' }] }] };
    const objects = [
      object('a', ['A']),
      object('b', ['A'], { enabled: false }),
      object('c', [], ligand),
    ];
    expect(fittableIn(objects).map(({ label }) => label)).toEqual(['a']);
  });
});

describe('commands that compare', () => {
  const ref = (residueNumber: string) => ({
    object: 'a',
    copy: null,
    chain: 'A',
    residueName: 'GLY',
    residueNumber,
    atom: 0,
  });
  const pairs = [true, true, false].map((identical, i) => ({
    mobile: ref(String(i + 1)),
    target: { ...ref(String(i + 11)), object: 'b' },
    identical,
    distance: i === 2 ? null : 0.5,
  }));
  const result = { rmsd: 0.5, atoms: 12, rejected: 0 };
  const comparison: ComparisonSummary = {
    by: 'sequence',
    mobile: 'a',
    target: 'b',
    result,
    pairs,
  };
  async function say(engine: object, text: string) {
    const lines: string[] = [];
    const bus = new CommandBus(fakeContext(engine), {
      onLog: ({ text: line }) => lines.push(line),
      onPending: () => {},
    });
    await bus.run(text);
    return lines.slice(1).join('\n');
  }

  it('tell how alike the sequences are', async () => {
    const engine = { superpose: async () => result, comparison: () => comparison };
    expect(await say(engine, 'align a, b')).toBe(
      'RMSD 0.500 Å over 12 atoms. 2 of 3 pairs of residues are identical (67%).',
    );
  });
  it('pass on pairs of selections, and say when one is missing', async () => {
    let asked: unknown;
    const engine = {
      fitAtoms: async (given: unknown) => {
        asked = given;
        return result;
      },
    };
    await say(engine, 'pair_fit a and name CA, b and name CA, a and name N, b and name N');
    expect(asked).toEqual([
      ['a and name CA', 'b and name CA'],
      ['a and name N', 'b and name N'],
    ]);
    expect(await say(engine, 'pair_fit a, b, c')).toContain('needs one to fit onto');
  });
  it('tell how well states fit', async () => {
    const engine = {
      fitStates: async (_: string, reference: number) => ({
        atoms: 70,
        reference,
        rmsds: [1, 0, 3],
      }),
    };
    expect(await say(engine, 'intra_fit a, 2')).toBe(
      'Fitted 2 states on state 2 by 70 atoms. RMSD 2.00 Å on average, and 3.00 Å at most, for state 3.',
    );
  });
  it('list the residues that move the most', async () => {
    const all = [0.1, 0.4, 0.2].map((rmsf, i) => ({ ...ref(String(i + 1)), rmsf }));
    const said = await say({ fluctuations: async () => all }, 'rmsf a');
    expect(said.split('\n').slice(0, 2)).toEqual([
      '3 residues: 0.23 Å on average. The most mobile:',
      expect.stringMatching(/GLY 2.*: 0\.40 Å/),
    ]);
  });
  it('can be saved as tables', async () => {
    const engine = {
      comparison: () => comparison,
      fluctuations: async () => [{ ...ref('1'), rmsf: 0.1234 }],
    } as never;
    const rows = await tableOf('alignment', engine, '');
    expect(rows).toHaveLength(4);
    expect(rows[1]!.slice(-2)).toEqual(['yes', '0.50']);
    expect(rows[3]!.slice(-2)).toEqual(['no', '']);
    expect((await tableOf('rmsf', engine, 'a'))[1]!.at(-1)).toBe('0.123');
  });
});
