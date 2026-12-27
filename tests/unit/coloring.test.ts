import { Structure, StructureProperties as Props } from 'molstar/lib/mol-model/structure';
import { describe, expect, it } from 'vitest';
import type { Coloring, Legend, Rgb } from '../../src/engine';
import { distinctLegends, isLight, onRamp } from '../../src/engine/color';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { matchAtoms } from '../../src/engine/molstar/structure/carry-over';
import { describeCharges } from '../../src/engine/molstar/structure/charges';
import {
  apply,
  carryColors,
  colorOf,
  hasCopyColors,
  legendsOf,
  paintsIn,
  restoreColors,
  saveColors,
} from '../../src/engine/molstar/structure/colors';
import { computePotential } from '../../src/engine/molstar/structure/electrostatics';
import { markPredicted } from '../../src/engine/molstar/structure/residues';
import {
  type Context,
  followsState,
  type Part,
  preparePaint,
} from '../../src/engine/molstar/structure/schemes';
import { MOLECULE_PALETTE as palette } from '../../src/ui/theme/molecule-colors';
import { loadAssembly, loadFixture, loadModels, selectIn } from './load-fixture';

const UNPAINTED = 0xcccccc;

function partOf(structure: Structure, atoms = Atoms.all(structure), more: Partial<Part> = {}) {
  const chains = [...new Set(valuesIn(structure, 'all', Props.chain.auth_asym_id))].sort();
  return { atoms, name: '4hhb', index: 0, chains, state: 1, states: 1, ...more } as Part;
}

function valuesIn<T>(
  structure: Structure,
  expression: string,
  get: (l: Parameters<typeof Props.chain.auth_asym_id>[0]) => T,
): T[] {
  const values: T[] = [];
  const atoms = expression === 'all' ? Atoms.all(structure) : selectIn(structure, expression);
  Atoms.forEachLocation(atoms, (location) => void values.push(get(location)));
  return values;
}

function color(
  structure: Structure,
  coloring: Coloring,
  part = partOf(structure),
  context: Partial<Context> = {},
) {
  const paint = preparePaint(coloring, [part], { palette, ...context });
  const painted = apply(paint, part.atoms);
  const [legend = null] = legendsOf([part.atoms], false);
  return { paint, painted, legend };
}

/** The different colours in a selection. */
function colorsOf(structure: Structure, expression: string, light = false): Rgb[] {
  const model = structure.models[0]!;
  return [...new Set(valuesIn(structure, expression, (l) => colorOf(model, l.element, light)))];
}

const ramp = (legend: Legend | null) => {
  if (legend?.kind !== 'ramp') throw new Error('Expected a ramp.');
  return legend;
};
const labels = (legend: Legend | null) => {
  if (legend?.kind !== 'keys') throw new Error('Expected keys.');
  return legend.keys.map(({ label }) => label);
};

describe('colours', () => {
  it('belong to atoms, so later ones win and carbons can be kept', async () => {
    const structure = await loadFixture('1crn');
    color(structure, { kind: 'chain' });
    color(structure, { kind: 'element', keepCarbons: true });
    expect(colorsOf(structure, 'elem C')).toEqual([palette.chains[0]]);
    expect(colorsOf(structure, 'elem N')).toEqual([palette.elements.N]);
    color(
      structure,
      { kind: 'uniform', color: 0x123456 },
      partOf(structure, selectIn(structure, 'elem N')),
    );
    expect(colorsOf(structure, 'elem N')).toEqual([0x123456]);
    expect(colorsOf(structure, 'elem O')).toEqual([palette.elements.O]);
    color(structure, { kind: 'element', keepCarbons: false, carbon: 0xffff00 });
    expect(colorsOf(structure, 'elem C')).toEqual([0xffff00]);
  });

  it('have a version for light backgrounds, except those that were chosen', async () => {
    const structure = await loadFixture('1crn');
    color(structure, { kind: 'element', keepCarbons: false });
    expect(colorsOf(structure, 'elem N', true)).toEqual([palette.onLight(palette.elements.N!)]);
    color(structure, { kind: 'uniform', color: 0xffff00 });
    expect(colorsOf(structure, 'all', true)).toEqual([0xffff00]);
    color(structure, { kind: 'element', keepCarbons: false, carbon: 0xffff00 });
    expect(colorsOf(structure, 'elem C', true)).toEqual([0xffff00]);
  });

  it('go to the same atoms of another state, with their legends', async () => {
    const [first, second] = (await loadModels('1d3z')).map((model) => Structure.ofModel(model));
    const [from, to] = [first!.models[0]!, second!.models[0]!];
    color(first!, { kind: 'hydrophobicity' });
    carryColors(from, to, matchAtoms(from, to)!);
    expect(colorsOf(second!, 'resn ILE')).toEqual(colorsOf(first!, 'resn ILE'));
    expect(paintsIn(second!).map(({ paint }) => paint.coloring.kind)).toEqual(['hydrophobicity']);
  });

  describe('of the copies in an assembly', () => {
    const inCopy = (structure: Structure, copy: number) => {
      const colors = new Set<Rgb>();
      Atoms.forEachLocation(selectIn(structure, `copy ${copy} and name CA`), ({ unit, element }) =>
        colors.add(colorOf(unit.model, element, false, unit.conformation.operator.name)),
      );
      return [...colors];
    };

    const paint = (structure: Structure, one: Rgb, selection: string) =>
      color(
        structure,
        { kind: 'uniform', color: one },
        partOf(structure, selectIn(structure, selection)),
      );

    it('can differ, and go back to being shared', async () => {
      const hexamer = await loadAssembly((await loadFixture('4ins')).models[0]!, '3');
      color(hexamer, { kind: 'copy' });
      expect([1, 2, 3].map((copy) => inCopy(hexamer, copy))).toEqual(
        palette.chains.slice(0, 3).map((one) => [one]),
      );
      expect(legendsOf([Atoms.all(hexamer)], false)[0]).toMatchObject({
        keys: [{ label: 'Copy 1' }, { label: 'Copy 2' }, { label: 'Copy 3' }],
      });

      const saved = saveColors(hexamer.models[0]!);
      paint(hexamer, 0xff0000, 'copy 2');
      expect([1, 2, 3].map((copy) => inCopy(hexamer, copy))).toEqual([
        [palette.chains[0]],
        [0xff0000],
        [palette.chains[2]],
      ]);
      expect(restoreColors(hexamer.models[0]!, saved)).toBe(true);
      expect(inCopy(hexamer, 2)).toEqual([palette.chains[1]]);

      color(hexamer, { kind: 'uniform', color: 0x00ff00 });
      expect(hasCopyColors(hexamer.models[0]!)).toBe(false);
      expect(inCopy(hexamer, 3)).toEqual([0x00ff00]);
    });

    it('stay shared while what is coloured is the same in all of them', async () => {
      const hexamer = await loadAssembly((await loadFixture('4ins')).models[0]!, '3');
      paint(hexamer, 0xff0000, 'chain A');
      expect(hasCopyColors(hexamer.models[0]!)).toBe(false);
      paint(hexamer, 0x00ff00, 'copy 1');
      expect(hasCopyColors(hexamer.models[0]!)).toBe(true);
    });
  });

  it('know which of them depend on the state', () => {
    const follows = (coloring: Coloring) => followsState(coloring);
    expect(follows({ kind: 'b_factor' })).toBe(true);
    expect(follows({ kind: 'spectrum', property: 'x', palette: 'rainbow' })).toBe(true);
    expect(follows({ kind: 'spectrum', property: 'resi', palette: 'rainbow' })).toBe(false);
    expect(follows({ kind: 'chain' })).toBe(false);
  });
});

describe('schemes for kinds of thing', () => {
  it('colour chains in turn and give the same molecule one colour', async () => {
    const structure = await loadFixture('4hhb');
    color(structure, { kind: 'chain' });
    for (const [i, chain] of ['A', 'B', 'C', 'D'].entries()) {
      expect(colorsOf(structure, `polymer and chain ${chain}`)).toEqual([palette.chains[i]]);
    }
    const { legend } = color(structure, { kind: 'entity' });
    const alpha = colorsOf(structure, 'polymer and chain A');
    expect(colorsOf(structure, 'polymer and chain C')).toEqual(alpha);
    expect(colorsOf(structure, 'polymer and chain B')).not.toEqual(alpha);
    expect(labels(legend)[0]).toMatch(/alpha/i);
    expect(labels(legend)).toHaveLength(5);
  });

  it('tell kinds of molecule apart, and list only those that are there', async () => {
    const hemoglobin = await loadFixture('4hhb');
    const { legend } = color(hemoglobin, { kind: 'molecule' });
    expect(labels(legend)).toEqual(['Protein', 'Ligand', 'Ion', 'Water']);
    const dna = await loadFixture('1bna');
    expect(labels(color(dna, { kind: 'molecule' }).legend)).toEqual(['DNA', 'Water']);
    const insulin = await loadFixture('4ins');
    expect(labels(color(insulin, { kind: 'molecule' }).legend)).toContain('Ion');
  });

  it('colour secondary structure, and leave everything else alone', async () => {
    const structure = await loadFixture('4hhb');
    const { legend } = color(structure, { kind: 'ss' });
    expect(labels(legend)).toEqual(['Helix', 'Loop']);
    expect(colorsOf(structure, 'ss h')).toEqual([palette.secondary.helix]);
    expect(colorsOf(structure, 'organic')).toEqual([UNPAINTED]);
    color(structure, { kind: 'ss', colors: { helix: 1 } });
    expect(colorsOf(structure, 'ss h', true)).toEqual([1]);
    expect(colorsOf(structure, 'ss l and polymer', true)).toEqual([
      palette.onLight(palette.secondary.loop),
    ]);
    const dna = await loadFixture('1bna');
    expect(color(dna, { kind: 'ss' }).painted).toBe(0);
  });

  it('sort residues as Lehninger does', async () => {
    const structure = await loadFixture('4hhb');
    color(structure, { kind: 'residue_type' });
    for (const [names, type] of [
      ['GLY+ALA+VAL+LEU+PRO+MET', 'aliphatic'],
      ['PHE+TYR+TRP', 'aromatic'],
      ['SER+THR+CYS+ASN+GLN', 'polar'],
      ['LYS+ARG+HIS', 'basic'],
      ['ASP+GLU', 'acidic'],
    ] as const) {
      expect(colorsOf(structure, `resn ${names}`)).toEqual([palette.residues[type]]);
    }
    color(structure, { kind: 'charge' });
    expect(colorsOf(structure, 'resn HIS')).toEqual([palette.charge.partial]);
    expect(colorsOf(structure, 'resn LYS+ARG')).toEqual([palette.charge.positive]);
    expect(colorsOf(structure, 'resn GLY+SER+PHE')).toEqual([palette.charge.neutral]);
    color(structure, { kind: 'polarity' });
    expect(colorsOf(structure, 'resn TRP')).toEqual([palette.polarity.nonpolar]);
    expect(colorsOf(structure, 'resn ASP')).toEqual([palette.polarity.charged]);
  });

  it('colour bases, and the charge of the backbone, in nucleic acids', async () => {
    const structure = await loadFixture('1bna');
    const { legend } = color(structure, { kind: 'residue_type' });
    expect(labels(legend)).toEqual(['Adenine', 'Cytosine', 'Guanine', 'Thymine or uracil']);
    const { legend: charge } = color(structure, { kind: 'charge' });
    expect(labels(charge)).toEqual(['Negative']);
    expect(color(structure, { kind: 'polarity' }).painted).toBe(0);
  });

  it('colour whole objects by their place in the list', async () => {
    const structure = await loadFixture('1crn');
    const { legend } = color(
      structure,
      { kind: 'object' },
      partOf(structure, undefined, { index: 2 }),
    );
    expect(colorsOf(structure, 'all')).toEqual([palette.chains[2]]);
    expect(labels(legend)).toEqual(['4hhb']);
  });
});

describe('schemes for numbers', () => {
  it('put residues on the Kyte–Doolittle scale', async () => {
    const structure = await loadFixture('4hhb');
    const { paint } = color(structure, { kind: 'hydrophobicity' });
    const colors = palette.ramps.hydrophobicity;
    expect(colorsOf(structure, 'resn ARG')).toEqual([colors[0]]);
    expect(colorsOf(structure, 'resn VAL')).toEqual([onRamp(colors, (4.2 + 4.5) / 9)]);
    expect(colorsOf(structure, 'solvent')).toEqual([UNPAINTED]);
    expect(ramp(paint.legend).labels).toEqual(['Water-loving', 'Water-fearing']);
  });

  it('use most of the range for B-factors, and mark the ends as open', async () => {
    const structure = await loadFixture('4hhb');
    const { paint } = color(structure, { kind: 'b_factor' });
    const all = valuesIn(structure, 'all', Props.atom.B_iso_or_equiv).sort((a, b) => a - b);
    expect(paint.range!.low).toBeCloseTo(all[Math.round(0.02 * (all.length - 1))]!, 3);
    expect(paint.range!.high).toBeCloseTo(all[Math.round(0.98 * (all.length - 1))]!, 3);
    expect(ramp(paint.legend).labels[1]).toBe(`≥ ${Math.round(paint.range!.high)}`);
  });

  it('show confidence instead, in AlphaFold’s colours, for predictions', async () => {
    const structure = await loadFixture('1crn');
    markPredicted(structure.models[0]!);
    const { legend } = color(structure, { kind: 'b_factor' });
    expect(legend).toMatchObject({ title: 'Confidence (pLDDT)' });
    expect(labels(legend)).toHaveLength(4);
    // Crambin's B-factors are all below 50.
    expect(colorsOf(structure, 'all')).toEqual([0xff7d45]);
  });

  it('run a rainbow through the file, or along each chain', async () => {
    const structure = await loadFixture('4hhb');
    const { rainbow } = palette.ramps;
    const spectrum = { kind: 'spectrum', property: 'count', palette: 'rainbow' } as const;
    color(structure, spectrum);
    expect(colorsOf(structure, 'id 1')).toEqual([rainbow[0]]);
    expect(colorsOf(structure, 'chain B and resi 1 and name N')).not.toEqual([rainbow[0]]);
    const other = await loadFixture('4hhb');
    const { paint } = color(other, { ...spectrum, perChain: true });
    for (const chain of ['A', 'B', 'C', 'D']) {
      expect(colorsOf(other, `chain ${chain} and resi 1 and name N`)).toEqual([rainbow[0]]);
    }
    expect(colorsOf(other, 'organic')).toEqual([UNPAINTED]);
    expect(ramp(paint.legend).labels).toEqual(['N-terminus', 'C-terminus']);
  });

  it('follow a number between limits with colours of one’s own, by residue if wanted', async () => {
    const structure = await loadFixture('1crn');
    const { paint } = color(structure, {
      kind: 'spectrum',
      property: 'resi',
      palette: [0x000000, 0xffffff],
      minimum: 10,
      maximum: 20,
    });
    expect(colorsOf(structure, 'resi 1-10')).toEqual([0x000000]);
    expect(colorsOf(structure, 'resi 15')).toEqual([0x808080]);
    expect(colorsOf(structure, 'resi 20-46', true)).toEqual([0xffffff]);
    expect(ramp(paint.legend).labels).toEqual(['≤ 10', '≥ 20']);
    color(structure, { kind: 'spectrum', property: 'b', palette: 'viridis', byResidue: true });
    expect(colorsOf(structure, 'resi 7')).toHaveLength(1);
  });

  it('only colour by state where there are several', async () => {
    const structure = await loadFixture('1d3z');
    expect(color(structure, { kind: 'state' }).painted).toBe(0);
    const part = partOf(structure, undefined, { state: 10, states: 10 });
    const { paint } = color(structure, { kind: 'state' }, part);
    expect(colorsOf(structure, 'all')).toEqual([palette.ramps.rainbow.at(-1)]);
    expect(ramp(paint.legend).labels).toEqual(['1', '10']);
  });

  it('keep an earlier scale when asked to', async () => {
    const structure = await loadFixture('1crn');
    const { paint } = color(structure, { kind: 'b_factor' }, undefined, {
      range: { low: 0, high: 100 },
    });
    expect(ramp(paint.legend).labels).toEqual(['0', '100']);
  });
});

describe('legends', () => {
  it('are for colours that can be seen, and none when only things are told apart', async () => {
    const structure = await loadFixture('4hhb');
    color(structure, { kind: 'chain' });
    expect(legendsOf([Atoms.all(structure)], false)).toEqual([]);
    const chain = selectIn(structure, 'chain A and polymer');
    color(structure, { kind: 'hydrophobicity' }, partOf(structure, chain));
    expect(legendsOf([Atoms.all(structure)], false)).toHaveLength(1);
    expect(legendsOf([selectIn(structure, 'chain B')], false)).toEqual([]);
    const [light] = legendsOf([chain], true);
    expect(ramp(light!).colors[8]).toBe(palette.onLight(palette.ramps.hydrophobicity[1]!));
    color(structure, { kind: 'uniform', color: 1 }, partOf(structure, chain));
    expect(legendsOf([Atoms.all(structure)], false)).toEqual([]);
  });

  it('leave out what is not drawn, and the end of long lists', async () => {
    const structure = await loadFixture('4hhb');
    color(structure, { kind: 'molecule' });
    const [legend] = legendsOf([selectIn(structure, 'not solvent')], false);
    expect(labels(legend!)).toEqual(['Protein', 'Ligand', 'Ion']);
    const colors = Array.from({ length: 20 }, (_, i) => 0x101010 * (i % 12) + i);
    const many = { ...palette, chains: colors };
    const parts = colors.map((_, index) =>
      partOf(structure, undefined, { name: `${index}`, index }),
    );
    const paint = preparePaint({ kind: 'object' }, parts, { palette: many });
    let i = 0;
    apply({ ...paint, color: () => colors[i++ % 20]! }, Atoms.all(structure));
    const [long] = legendsOf([Atoms.all(structure)], false);
    expect(labels(long!)).toHaveLength(12);
    expect(long!.note).toBe('and 8 more');
  });

  it('are shown once for objects that share them', () => {
    const one: Legend = { kind: 'ramp', title: 'Occupancy', colors: [1, 2], labels: ['0', '1'] };
    expect(distinctLegends([one, { ...one }, { ...one, title: 'Other' }])).toHaveLength(2);
  });
});

describe('the electrostatic estimate', () => {
  it('follows Coulomb’s law outside a lone ion', () => {
    const at = (x: number) => Float32Array.from([x]);
    const job = { x: at(0), y: at(0), z: at(0), radius: at(1.6), wanted: 1 };
    const [found] = computePotential({ ...job, charges: Float32Array.from([10, 0, 0, 1]) });
    // Nothing covers the ion, so the potential is that in its middle.
    expect(found).toBeCloseTo(332.06 / (4 * 10 * 10), 3);
    const [far] = computePotential({ ...job, charges: Float32Array.from([30, 0, 0, 1]) });
    expect(far).toBe(0);
  });

  it('counts the charges that a textbook would', async () => {
    const total = async (id: string, expression?: string) => {
      const structure = await loadFixture(id);
      const { charges } = describeCharges(structure).job;
      let sum = 0;
      for (let i = 3; i < charges.length; i += 4) sum += charges[i]!;
      const residues = (names: string) =>
        valuesIn(structure, `polymer and name CA and resn ${names}`, () => 1).length;
      return { sum, expected: expression ? 0 : residues('LYS+ARG') - residues('ASP+GLU') };
    };
    // Crambin's ends cancel out.
    const crambin = await total('1crn');
    expect(crambin.sum).toBeCloseTo(crambin.expected);
    // Twelve bases to a strand, and the first has no phosphate.
    expect((await total('1bna', 'dna')).sum).toBeCloseTo(-22);
  });

  it('finds DNA negative, and the lysines of a protein positive', async () => {
    const mean = (structure: Structure, expression: string) => {
      const { job, wanted } = describeCharges(structure);
      const found = computePotential(job);
      const atoms = new Set(valuesIn(structure, expression, (l) => l.element));
      const chosen = wanted.flatMap(({ atom }, i) => (atoms.has(atom) ? [found[i]!] : []));
      return chosen.reduce((a, b) => a + b, 0) / chosen.length;
    };
    expect(mean(await loadFixture('1bna'), 'polymer')).toBeLessThan(-5);
    const hemoglobin = await loadFixture('4hhb');
    expect(mean(hemoglobin, 'resn LYS and name NZ')).toBeGreaterThan(3);
    expect(mean(hemoglobin, 'resn ASP and name OD1')).toBeLessThan(-3);
    const { wanted } = describeCharges(hemoglobin);
    expect(wanted).toHaveLength(valuesIn(hemoglobin, 'not solvent', () => 1).length);
  });
});

it('ramps go through their colours evenly', () => {
  expect(onRamp([0x000000, 0xffffff], 0.5)).toBe(0x808080);
  expect(onRamp([1, 2, 3], -1)).toBe(1);
  expect(onRamp([1, 2, 3], 5)).toBe(3);
  expect(onRamp([7], 0.3)).toBe(7);
  expect([isLight(0xffffff), isLight(0x0c0909)]).toEqual([true, false]);
});
