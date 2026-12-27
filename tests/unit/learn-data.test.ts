import { describe, expect, it } from 'vitest';
import { parseCommand } from '../../src/commands/parser';
import type { EntryFacts } from '../../src/engine';
import { SIDE_CHAINS } from '../../src/engine/molstar/structure/sidechains';
import { aminoAcid, aminoAcids, aminoAcidsByGroup } from '../../src/learn/amino-acids';
import { glossary, term } from '../../src/learn/glossary';
import { LEVELS, levelCommands, levelText } from '../../src/learn/levels';
import { qualityNotes } from '../../src/learn/quality';

const MASSES: Readonly<Record<string, number>> = { C: 12.011, N: 14.007, O: 15.999, S: 32.06 };
const VALENCES: Readonly<Record<string, number>> = { C: 4, N: 3, O: 2, S: 2 };
const HYDROGEN = 1.008;

const FACTS: EntryFacts = {
  object: '4hhb',
  title: 'Deoxyhaemoglobin',
  pdb: '4HHB',
  keywords: 'Oxygen transport',
  experiment: { method: 'X-ray diffraction', resolution: 1.74 },
  rWork: 0.16,
  rFree: 0.19,
  deposited: '1984-03-07',
  released: '1984-07-17',
  citation: null,
  entities: [],
  organisms: [],
  alignments: [],
  missing: 0,
  missingChains: [],
  predicted: false,
  confidence: null,
  states: 1,
  assemblies: [],
  alternateResidues: 0,
  hydrogens: false,
};
const titles = (change: Partial<EntryFacts>) =>
  qualityNotes({ ...FACTS, ...change }).map(({ title }) => title);

describe('the amino acid chart (E13-S4)', () => {
  it('has all 20, each with codes of its own and in one group', () => {
    expect(new Set(aminoAcids().map(({ component }) => component)).size).toBe(20);
    expect(new Set(aminoAcids().map(({ code }) => code)).size).toBe(20);
    expect(aminoAcidsByGroup().flatMap(({ members }) => members)).toHaveLength(20);
    expect(aminoAcid('trp')?.name).toBe('Tryptophan');
    expect(aminoAcid('HEM')).toBeNull();
  });

  it.each(aminoAcids())('draws $name with the right atoms', ({ component, weight, drawing }) => {
    const names = drawing.atoms.map(({ name }) => name);
    // The library starts from CB, which comes from the backbone.
    const side = SIDE_CHAINS[component]!.map(({ name }) => name);
    if (component !== 'GLY') side.push('CB');
    expect([...names].sort()).toEqual(['N', 'CA', 'C', 'O', 'OXT', ...side].sort());

    // What the bonds leave open is filled with hydrogens, so the drawing gives the weight. The
    // table has it without the water that a chain loses, and in no particular charge.
    const used = drawing.atoms.map(() => 0);
    const aromatic = new Set<number>();
    for (const { a, b, order, aromatic: ring } of drawing.bonds) {
      for (const at of [a, b]) {
        used[at]! += ring ? 1 : order;
        if (ring) aromatic.add(at);
      }
    }
    let total = 0;
    const openings: number[] = [];
    for (const [i, { element, charge, name }] of drawing.atoms.entries()) {
      total += MASSES[element]!;
      // Of the ring nitrogens, those with a hydrogen give a pair of electrons rather than a bond.
      const donor = element === 'N' && aromatic.has(i) && /^(ND1|NE1)$/.test(name);
      const open = VALENCES[element]! + (element === 'N' ? charge : -Math.abs(charge));
      const missing = open - used[i]! - (aromatic.has(i) && !donor ? 1 : 0);
      openings.push(missing);
      total += HYDROGEN * missing;
    }
    // Those on oxygens, nitrogens and sulfurs are written out, so they have to be right.
    const written = drawing.atoms.filter(({ element }) => element !== 'C');
    expect(written.map(({ name, hydrogens }) => `${name} ${hydrogens}`)).toEqual(
      written.map((atom) => `${atom.name} ${openings[drawing.atoms.indexOf(atom)]!}`),
    );
    const charges = drawing.atoms.reduce((sum, { charge }) => sum + charge, 0);
    expect(total - HYDROGEN * charges - 18.015).toBeCloseTo(weight, 0);
  });

  it.each(aminoAcids())('keeps the atoms of $name apart, with even bonds', ({ drawing }) => {
    const { atoms, bonds } = drawing;
    const between = (a: number, b: number) =>
      Math.hypot(atoms[a]!.at[0] - atoms[b]!.at[0], atoms[a]!.at[1] - atoms[b]!.at[1]);
    for (const { a, b } of bonds) {
      expect(between(a, b)).toBeGreaterThan(0.85);
      expect(between(a, b)).toBeLessThan(1.2);
    }
    // Where three bonds meet they are a third of a turn apart, or nearly so at a ring.
    for (const middle of atoms.keys()) {
      const around = bonds.flatMap(({ a, b }) => (a === middle ? [b] : b === middle ? [a] : []));
      for (const one of around) {
        for (const two of around) if (one < two) expect(between(one, two)).toBeGreaterThan(1.5);
      }
    }
    for (let a = 0; a < atoms.length; a++) {
      for (let b = 0; b < a; b++) expect(between(a, b)).toBeGreaterThan(0.7);
    }
  });
});

describe('the glossary (E13-S8)', () => {
  it('explains every word that the plan names', () => {
    for (const name of [
      'b-factor',
      'asymmetric-unit',
      'alternate-location',
      'heteroatom',
      'sasa',
      'rmsd',
      'phi-psi',
    ]) {
      expect(term(name), name).not.toBeNull();
    }
  });

  it('has short texts for a tooltip, and leads only to terms that exist', () => {
    const names = glossary().map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const { name, short, long, see = [] } of glossary()) {
      expect(short.length, name).toBeLessThan(220);
      expect(long.length, name).toBeGreaterThan(0);
      for (const other of see) expect(names, name).toContain(other);
      expect(see, name).not.toContain(name);
    }
  });
});

describe('what the numbers of an entry mean (E13-S2)', () => {
  it('says more about what to doubt as the resolution gets worse', () => {
    const kinds = [1, 1.6, 2.2, 3.2, 4.5].map(
      (resolution) =>
        qualityNotes({ ...FACTS, experiment: { method: 'X-ray diffraction', resolution } })[0]!,
    );
    expect(kinds.map(({ kind }) => kind)).toEqual(['trust', 'trust', 'trust', 'care', 'care']);
    // The plan's own example.
    expect(kinds[3]!.title).toBe('At 3.2 Å, side-chain positions are approximate');
  });

  it('warns about a wide gap between R-work and R-free, and about missing residues', () => {
    const wide = qualityNotes({ ...FACTS, rFree: 0.27 });
    expect(wide.find(({ title }) => title.startsWith('R-work'))?.kind).toBe('care');
    const gaps = qualityNotes({
      ...FACTS,
      missing: 5,
      missingChains: [{ chain: 'A', residues: 5 }],
    });
    expect(gaps.find(({ text }) => text.includes('5 in chain A'))?.kind).toBe('care');
  });

  it('explains pLDDT for a prediction, and says nothing of experiments', () => {
    const notes = qualityNotes({
      ...FACTS,
      predicted: true,
      experiment: null,
      rWork: null,
      rFree: null,
      confidence: { mean: 62, veryHigh: 0.2, confident: 0.3, low: 0.2, veryLow: 0.3 },
    });
    expect(notes[0]!.title).toBe('This is a prediction, not a measurement');
    expect(notes[1]).toMatchObject({ kind: 'care', term: 'plddt' });
    expect(notes[1]!.text).toContain('50% are below 70');
    expect(notes.some(({ title }) => /R-work|hydrogens/i.test(title))).toBe(false);
  });

  it('only links to terms that the glossary has', () => {
    const every = [
      ...qualityNotes({
        ...FACTS,
        missing: 1,
        missingChains: [{ chain: 'A', residues: 1 }],
        alternateResidues: 2,
        assemblies: [{ id: '1', form: 'tetrameric' }],
      }),
      ...qualityNotes({
        ...FACTS,
        experiment: { method: 'Solution NMR', resolution: null },
        states: 20,
      }),
    ];
    for (const { term: name } of every) if (name) expect(term(name), name).not.toBeNull();
    expect(titles({ hydrogens: true })).not.toContain('No hydrogens');
  });
});

describe('the rings of the amino acids', () => {
  it.each([
    ['PHE', 3],
    ['TYR', 3],
    ['TRP', 4],
    ['HIS', 2],
  ])('%s has %i double bonds in them, and none next to each other', (component, count) => {
    const { bonds, rings } = aminoAcid(component)!.drawing;
    const inRing = new Set(rings.flat());
    const ends = bonds
      .filter(({ a, b, order }) => order === 2 && inRing.has(a) && inRing.has(b))
      .flatMap(({ a, b }) => [a, b]);
    expect(ends).toHaveLength(count * 2);
    expect(new Set(ends).size).toBe(ends.length);
  });
});

describe('the four levels of structure (E13-S5)', () => {
  it.each(LEVELS)('shows and explains the %s level', (level) => {
    const facts = { ...FACTS, assemblies: [{ id: '1', form: 'tetrameric' }] };
    const commands = levelCommands(level, '4hhb', facts).map(parseCommand);
    expect(commands.length).toBeGreaterThan(1);
    for (const command of commands) {
      if (command.name === 'set') {
        expect(command.args).toEqual({ name: 'assembly', value: '1', selection: '4hhb' });
      }
    }
    expect(levelText(level, null, facts).join(' ').length).toBeGreaterThan(100);
  });
});
