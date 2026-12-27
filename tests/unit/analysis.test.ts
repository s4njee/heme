import { describe, expect, it, vi } from 'vitest';
import { compositionOf } from '../../src/analysis/composition';
import { outline } from '../../src/analysis/contours';
import { describeResidue, joinTitles, titled } from '../../src/analysis/names';
import { regionOf, regionsFor, SIZE } from '../../src/analysis/ramachandran';
import { tableOf } from '../../src/analysis/tables';
import { numberedPlaces, roundStep, ticks } from '../../src/analysis/ticks';
import { CommandBus } from '../../src/commands/bus';
import {
  CONTACT_KINDS,
  type FocusSummary,
  type InteractionSummary,
  type ResidueSummary,
  TORSION_CLASSES,
} from '../../src/engine';
import { scopesOf, selectResidues } from '../../src/state/analysis';
import { fakeContext } from './fake-context';

const ref = (residueName: string, residueNumber: string, chain = 'A') => ({
  object: '1lyz',
  copy: null,
  chain,
  residueName,
  residueNumber,
  atom: Number(residueNumber),
});

const LYSOZYME =
  'KVFGRCELAAAMKRHGLDNYRGYSLGNWVCAAKFESNFNTQATNRNTDGSTDYGILQINSRWWCNDGRTPGSRNLCNIPCSALLSSDITASVNCAKKIVSDGNGMNAWVAWRNRCKGTDVQAWIRGCRL';
const chainOf = (sequence: string, molecule = 'protein', bridged = false): ResidueSummary[] =>
  [...sequence].map((code, i) => ({
    ...ref(code, String(i + 1)),
    molecule: molecule as ResidueSummary['molecule'],
    code,
    b: 10,
    atoms: 5,
    bridged: bridged && code === 'C',
  }));

describe('composition', () => {
  it('agrees with ProtParam on lysozyme', () => {
    const found = compositionOf(chainOf(LYSOZYME))!;
    expect(found.residues).toBe(129);
    expect(found.weight).toBeCloseTo(14313.1, 0);
    expect(found.isoelectric).toBeCloseTo(9.32, 1);
    expect(found.counts[0]).toMatchObject({ count: 14, code: 'N' });
    expect(found.charge).toBeGreaterThan(7);
  });

  it('takes two hydrogens away for each disulfide bond', () => {
    const [free, bonded] = [false, true].map((bridged) =>
      compositionOf(chainOf(LYSOZYME, 'protein', bridged))!,
    );
    expect(free!.weight - bonded!.weight).toBeCloseTo(8 * 1.008, 1);
    expect(bonded!.bridges).toBe(4);
  });

  it('weighs DNA, and says nothing about waters', () => {
    const dna = compositionOf(chainOf('CGCGAATTCGCG', 'dna'))!;
    expect(dna.weight).toBeGreaterThan(3600);
    expect(dna.weight).toBeLessThan(3700);
    expect(dna.charge).toBe(-11);
    expect(dna.isoelectric).toBeNull();
    expect(compositionOf(chainOf('OO', 'water'))).toBeNull();
  });
});

describe('the Ramachandran maps', () => {
  it('allow helices and strands, and more to glycine', () => {
    expect(regionOf('general', -63, -43)).toBe('allowed');
    expect(regionOf('general', -120, 130)).toBe('allowed');
    expect(regionOf('general', 120, -60)).toBe('outlier');
    expect(regionOf('glycine', 85, 10)).toBe('allowed');
    expect(regionOf('glycine', 90, -170)).toBe('allowed');
    // Its ring holds φ of proline near −65°.
    expect(regionOf('proline', -65, 140)).toBe('allowed');
    expect(regionOf('proline', -130, 140)).toBe('outlier');
  });

  it('are the same on both sides of 180°', () => {
    for (const kind of TORSION_CLASSES) {
      expect(regionOf(kind, -180, 170)).toBe(regionOf(kind, 180, 170));
      const { usual, least } = regionsFor(kind);
      expect(usual).toHaveLength(SIZE * SIZE);
      usual.forEach((value, i) => value > 0 && expect(least[i]).toBeGreaterThan(0));
    }
  });
});

describe('drawing', () => {
  it('outlines what is above 0, also at the edges', () => {
    const same = (value: number) => value;
    const peak = new Float32Array(25).fill(-1);
    peak[12] = 1;
    expect(outline(peak, 5, same, same).match(/M/g)).toHaveLength(1);
    const full = new Float32Array(9).fill(1);
    const path = outline(full, 3, same, same);
    const numbers = [...path.matchAll(/[\d.]+/g)].map(Number);
    expect([Math.min(...numbers), Math.max(...numbers)]).toEqual([0, 2]);
    expect(outline(new Float32Array(9).fill(-1), 3, same, same)).toBe('');
    // A ring has an outline inside as well.
    const ring = new Float32Array(49).fill(-1);
    for (const i of [16, 17, 18, 23, 25, 30, 31, 32]) ring[i] = 1;
    expect(outline(ring, 7, same, same).match(/M/g)).toHaveLength(2);
  });

  it('puts ticks at round numbers', () => {
    expect(ticks(0, 68, 4)).toEqual([0, 20, 40, 60]);
    expect(ticks(0, 100, 4)).toEqual([0, 50, 100]);
    expect(roundStep(0.3)).toBeCloseTo(0.5);
    const numbers = Array.from({ length: 60 }, (_, i) => String(i + 1));
    expect(numberedPlaces(numbers, 6).map((place) => numbers[place])).toEqual([
      ...['10', '20', '30', '40', '50', '60'],
    ]);
  });
});

describe('names', () => {
  it('says where a residue is', () => {
    expect(describeResidue(ref('HIS', '87'))).toBe('HIS 87, chain A');
    expect(describeResidue({ ...ref('HIS', '87'), copy: 2 }, true)).toBe(
      'HIS 87, chain A, copy 2, 1lyz',
    );
    expect(joinTitles(['Chain A', 'Chain B'])).toBe('Chain A and chain B');
    expect([titled('HIS'), titled('HEM')]).toEqual(['His', 'HEM']);
  });

  it('writes a selection for what was clicked', () => {
    expect(selectResidues([ref('CYS', '6'), ref('CYS', '127')])).toEqual({
      name: 'select',
      args: {
        name: 'sele',
        selection: '(1lyz and chain A and resi 6) or (1lyz and chain A and resi 127)',
      },
    });
  });

  it('offers what is turned on, its chains and selections', () => {
    const part = (kind: string) => ({ kind, selection: '', label: '', residues: 1, shown: true });
    const object = (name: string, enabled: boolean) => ({
      name,
      enabled,
      parts: [
        { id: 'A', selection: 'chain A', parts: [part('polymer'), part('water')] },
        { id: 'W', selection: 'chain W', parts: [part('water')] },
      ],
    });
    const scopes = scopesOf(
      [object('1lyz', true), object('4hhb', false)] as never,
      [
        { name: 'sele', atoms: 3 },
        { name: 'none', atoms: 0 },
      ] as never,
    );
    expect(scopes.map(({ selection }) => selection)).toEqual([
      '',
      '1lyz',
      '1lyz and chain A',
      'sele',
    ]);
  });
});

const set: InteractionSummary = {
  name: 'focus',
  enabled: true,
  kinds: [
    { kind: 'hbond', count: 2, shown: true, color: 0 },
    { kind: 'metal', count: 0, shown: true, color: 0 },
  ],
};
const contact = {
  name: 'focus',
  kind: 'hbond' as const,
  from: { ...ref('HEM', '142'), atomNames: ['O1D'] },
  to: { ...ref('HIS', '45'), atomNames: ['NE2'] },
  distance: 2.94,
};
const focus: FocusSummary = {
  kind: 'interface',
  titles: ['Chain A', 'Chain B'],
  selections: ['chain A', 'chain B'],
  residues: [
    { ...ref('ARG', '31'), distance: 2.9, kinds: ['hbond'], side: 0, buried: 80 },
    { ...ref('PHE', '122', 'B'), distance: 3.4, kinds: [], side: 1, buried: 60 },
  ],
  interactions: [contact],
  buried: 1656,
};

function setup() {
  const engine = {
    findInteractions: vi.fn(async (name: string) => ({ ...set, name })),
    findBackboneBonds: vi.fn(async (name: string) => ({ ...set, name })),
    showInteractions: vi.fn(async () => {}),
    focus: vi.fn(async () => focus),
    focused: () => focus,
    interactions: () => [{ ...set, name: 'contacts01' }],
    interactionList: vi.fn(() => [contact]),
    torsions: () => [{ ...ref('ASN', '19'), phi: 120, psi: -60, class: 'general' }],
    areas: async () => [{ ...ref('ASN', '19'), area: 100.4, relative: 0.5 }],
    disulfides: () => [
      { from: ref('CYS', '6'), to: ref('CYS', '127'), distance: 2.061, dihedral: -102 },
    ],
    residues: () => chainOf(LYSOZYME),
    distances: () => ({
      residues: [ref('CYS', '6'), ref('CYS', '127')],
      distances: Float32Array.of(0, 5.5, 5.5, 0),
    }),
    setEnabled: vi.fn(async () => {}),
  };
  const lines: string[] = [];
  const files = new Map<string, string>();
  const download = (name: string, text: string) => void files.set(name, text);
  const bus = new CommandBus(fakeContext(engine, { download }), {
    onLog: ({ text }) => lines.push(text),
    onPending: () => {},
  });
  return { bus, engine, lines, files };
}

describe('commands', () => {
  it('names what it finds, and tells what that is', async () => {
    const { bus, engine, lines } = setup();
    await bus.run('interactions resn HEM, chain A, metal hbond');
    expect(engine.findInteractions).toHaveBeenCalledWith('contacts02', 'resn HEM', 'chain A', [
      'metal',
      'hbond',
    ]);
    expect(lines.at(-1)).toBe('contacts02: hydrogen bonds 2');
    await bus.run('interactions resn HEM, name=pocket');
    expect(engine.findInteractions).toHaveBeenLastCalledWith(
      'pocket',
      'resn HEM',
      null,
      CONTACT_KINDS,
    );
    expect(await bus.run('interactions resn HEM, types=hbnd')).toBe(false);
    expect(lines.at(-1)).toContain('Did you mean “hbond”?');
    await bus.run('backbone_bonds');
    expect(engine.findBackboneBonds).toHaveBeenCalledWith('backbone01', '');
  });

  it('shows and hides types, and turns sets off like objects', async () => {
    const { bus, engine } = setup();
    await bus.run('hide_interactions hydrophobic, contacts01');
    expect(engine.showInteractions).toHaveBeenCalledWith(['hydrophobic'], false, 'contacts01');
    await bus.run('disable contacts01');
    expect(engine.setEnabled).toHaveBeenCalledWith('contacts01', false);
  });

  it('looks at interfaces and stops', async () => {
    const { bus, engine, lines } = setup();
    await bus.run('interface chain A, chain B');
    expect(engine.focus).toHaveBeenCalledWith({
      kind: 'interface',
      selections: ['chain A', 'chain B'],
    });
    expect(lines.at(-1)).toContain('1 residue of chain A and 1 residue of chain B');
    expect(lines.at(-1)).toContain('the interface is 828 Å²');
    await bus.run('unfocus');
    expect(engine.focus).toHaveBeenLastCalledWith(null);
  });

  it.each([
    ['get_area', '100 Å² over 1 residue.'],
    ['disulfides', 'CYS 6, chain A – CYS 127, chain A: 2.06 Å'],
    ['ramachandran', 'ASN 19, chain A: φ 120°, ψ -60°'],
    ['composition', 'pI 9.3'],
  ])('%s tells what it finds', async (command, text) => {
    const { bus, lines } = setup();
    expect(await bus.run(command)).toBe(true);
    expect(lines.at(-1)).toContain(text);
  });

  it('saves every table', async () => {
    const { bus, files, lines } = setup();
    await bus.run('save_table interactions, found, contacts01');
    expect(files.get('found.csv')).toMatch(/^\uFEFFset,type,object 1,/);
    expect(files.get('found.csv')).toContain('focus,Hydrogen bonds,1lyz,,A,HEM,142,O1D,');
    expect(lines.at(-1)).toBe('Saved found.csv, with 1 row.');
    await bus.run('save_table focus, sides.csv');
    expect(files.get('sides.csv')).toContain('Chain B,1lyz,,B,PHE,122,3.40,,60.0');
    for (const table of ['torsions', 'b_factors', 'areas', 'disulfides', 'composition']) {
      expect(await bus.run(`save_table ${table}, ${table}`)).toBe(true);
    }
    expect(files.get('torsions.csv')).toContain('120.0,-60.0,general,outlier');
    await bus.run('save_table ca_distances, map');
    expect(files.get('map.csv')).toContain('A CYS 6,0.0,5.5');
    expect(await bus.run('save_table angles, x')).toBe(false);
  });

  it('has only a heading for a table of nothing', async () => {
    const engine = { focused: () => null } as never;
    expect(await tableOf('focus', engine, '')).toHaveLength(1);
  });
});
