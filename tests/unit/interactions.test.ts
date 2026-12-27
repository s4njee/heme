import type { Structure } from 'molstar/lib/mol-model/structure';
import { Task } from 'molstar/lib/mol-task';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ContactKind } from '../../src/engine';
import { INTERACTION_KINDS } from '../../src/engine';
import { interactionLegend } from '../../src/engine/interactions';
import {
  describeBalls,
  relativeArea,
  sumByOwner,
} from '../../src/engine/molstar/structure/accessibility';
import { computeAreas } from '../../src/engine/molstar/structure/area';
import { backboneBonds, peptidesIn, torsionsOf } from '../../src/engine/molstar/structure/backbone';
import { disulfidesIn } from '../../src/engine/molstar/structure/disulfides';
import { distancesBetween } from '../../src/engine/molstar/structure/distance-map';
import {
  contactsBetween,
  type Found,
  prepareContacts,
} from '../../src/engine/molstar/structure/interactions';
import { listOf } from '../../src/engine/molstar/structure/interaction-sets';
import { locateIn, type Place } from '../../src/engine/molstar/structure/measurements';
import { residuesIn } from '../../src/engine/molstar/structure/residue-list';
import { regionOf } from '../../src/analysis/ramachandran';
import { loadFixture, selectIn } from './load-fixture';

let hemoglobin: Structure;
let crambin: Structure;
let insulin: Structure;
let lysozyme: Structure;
beforeAll(async () => {
  [hemoglobin, crambin, insulin, lysozyme] = (await Promise.all(
    ['4hhb', '1crn', '4ins', '1lyz'].map((id) => loadFixture(id)),
  )) as [Structure, Structure, Structure, Structure];
  for (const structure of [hemoglobin, crambin, insulin, lysozyme]) {
    await Task.create('', (ctx) => prepareContacts(ctx, structure.models[0]!)).run();
  }
});

const at = (structure: Structure, selection: string): Place[] => [
  { object: 1, atoms: selectIn(structure, selection) },
];
const residuesOf = (structure: Structure, selection: string) =>
  residuesIn([{ object: 1, name: 'it', atoms: selectIn(structure, selection) }]);

function read(structure: Structure, found: readonly Found[]) {
  const objects = new Map([[1, { name: 'it', structure }]]);
  return listOf({ name: '', found }, locateIn(new Map([[1, structure]])), objects);
}

/** Each as “metal A142.FE A87.NE2”. */
function between(structure: Structure, one: string, other: string, kinds?: ContactKind[]) {
  return read(structure, contactsBetween(at(structure, one), at(structure, other), kinds)).map(
    ({ kind, from, to }) =>
      [
        kind,
        ...[from, to].map((end) => `${end.chain}${end.residueNumber}.${end.atomNames.join('+')}`),
      ].join(' '),
  );
}
const of = (kind: string, all: readonly string[]) =>
  all.filter((one) => one.startsWith(`${kind} `)).map((one) => one.slice(kind.length + 1));

describe('interactions', () => {
  it('finds what holds a heme in hemoglobin', () => {
    const found = between(hemoglobin, 'chain A and resn HEM', 'all');
    expect(of('metal', found)).toEqual(['A142.FE A87.NE2']);
    expect(of('salt_bridge', found)).toEqual(['A142.O2D A45.NE2']);
    expect(of('hbond', found)).toEqual(['A142.O1D A159.O']);
    // Phe 43 and Leu 101 are in every textbook picture of the pocket.
    expect(of('hydrophobic', found)).toContain('A142.CHD A43.CZ');
    expect(of('hydrophobic', found)).toContain('A142.CHC A101.CD2');
  });

  it('finds the salt bridges that Perutz described in the tense state', () => {
    const found = of('salt_bridge', between(hemoglobin, 'all', 'all', ['salt_bridge']));
    expect(found).toEqual(
      expect.arrayContaining(['A141.NH1 C126.OD2', 'A40.NZ D146.OXT', 'D146.NE2 D94.OD1']),
    );
  });

  it('finds zinc between histidines, and a charge over a ring', () => {
    const zinc = of('metal', between(insulin, 'resn ZN', 'all'));
    expect(zinc).toEqual(expect.arrayContaining(['B101.ZN B10.NE2', 'D101.ZN D10.NE2']));
    expect(of('cation_pi', between(lysozyme, 'all', 'all'))).toEqual([
      'A1.NZ A3.CG+CD1+CD2+CE1+CE2+CZ',
    ]);
  });

  it('looks only for the kinds that were asked for, and only between the sides', () => {
    const found = between(hemoglobin, 'chain A and resn HEM', 'chain A and resi 87', ['metal']);
    expect(found).toEqual(['metal A142.FE A87.NE2']);
    expect(between(hemoglobin, 'chain A and resn HEM', 'chain B')).toEqual([]);
  });

  it('explains only the colours that are drawn', () => {
    const kinds = INTERACTION_KINDS.map((kind, i) => ({
      kind,
      count: i < 3 ? 1 : 0,
      shown: i !== 1,
      color: i,
    }));
    const legend = interactionLegend([{ name: 'a', enabled: true, kinds }]);
    expect(legend).toMatchObject({
      kind: 'keys',
      keys: [
        { label: 'Hydrogen bonds', color: 0 },
        { label: 'π-stacking', color: 2 },
      ],
    });
    expect(interactionLegend([{ name: 'a', enabled: false, kinds }])).toBeNull();
  });
});

describe('the backbone', () => {
  it('has bonds to the fourth residue in helices, and rungs in sheets', () => {
    const bonds = read(crambin, backboneBonds(peptidesIn(at(crambin, 'all'))));
    const pairs = (kind: string) =>
      bonds
        .filter((one) => one.kind === kind)
        .map(({ from, to }) => `${from.residueNumber}>${to.residueNumber}`);
    expect(pairs('helix_bond')).toEqual(
      expect.arrayContaining(['10>6', '13>9', '17>13', '26>22', '30>26']),
    );
    for (const pair of pairs('helix_bond')) {
      const [from, to] = pair.split('>').map(Number);
      expect(from! - to!).toBe(4);
    }
    expect(pairs('ladder_bond')).toEqual(expect.arrayContaining(['3>33', '33>3', '35>1', '4>46']));
  });

  it('turns as it should in a helix and in a strand', () => {
    const torsions = torsionsOf(peptidesIn(at(crambin, 'all')));
    // The first and the last residue lack a neighbour.
    expect(torsions).toHaveLength(44);
    const numbered = (n: number) => torsions.find(({ peptide }) => peptide.place === n)!;
    expect(numbered(10).phi).toBeCloseTo(-63, 0);
    expect(numbered(10).psi).toBeCloseTo(-43, 0);
    expect(numbered(34).phi).toBeCloseTo(-112, 0);
    expect(numbered(34).psi).toBeCloseTo(130, 0);
    expect(numbered(4).class).toBe('pre_proline');
    expect(numbered(5).class).toBe('proline');
    expect(numbered(20).class).toBe('glycine');
  });

  it('has no outliers in a very good structure', () => {
    const regions = torsionsOf(peptidesIn(at(crambin, 'all'))).map((one) =>
      regionOf(one.class, one.phi, one.psi),
    );
    expect(regions.filter((region) => region === 'outlier')).toEqual([]);
    expect(regions.filter((region) => region === 'allowed').length).toBeGreaterThan(40);
  });
});

describe('what there is to know about residues', () => {
  it('goes through chains by name, whatever the order in the file', () => {
    const chains = residuesOf(hemoglobin, 'polymer').map(({ ref }) => ref.chain);
    expect(chains.filter((chain, i) => chain !== chains[i - 1])).toEqual(['A', 'B', 'C', 'D']);
  });

  it('finds the disulfide bonds of lysozyme and insulin', () => {
    const pairs = (structure: Structure) =>
      disulfidesIn(residuesOf(structure, 'all')).map(({ from, to }) =>
        [from, to].map((end) => `${end.chain}${end.residueNumber}`).join(' '),
      );
    expect(pairs(lysozyme).sort()).toEqual(['A30 A115', 'A6 A127', 'A64 A80', 'A76 A94']);
    expect(pairs(insulin)).toEqual(expect.arrayContaining(['A6 A11', 'A7 B7', 'A20 B19']));
    expect(disulfidesIn(residuesOf(hemoglobin, 'all'))).toEqual([]);
  });

  it('measures the surface of balls', () => {
    const alone = computeAreas({
      positions: Float32Array.of(0, 0, 0),
      radii: Float32Array.of(1.6),
      probe: 1.4,
    });
    expect(alone[0]).toBeCloseTo(4 * Math.PI * 9, 1);
    const inside = computeAreas({
      positions: Float32Array.of(0, 0, 0, 0.1, 0, 0),
      radii: Float32Array.of(1, 4),
      probe: 1.4,
    });
    expect(inside[0]).toBe(0);
  });

  it('measures what water reaches of a protein', () => {
    const residues = residuesOf(crambin, 'all');
    const { job, owners } = describeBalls(residues);
    const areas = sumByOwner(computeAreas(job), owners, residues.length);
    const total = areas.reduce((sum, one) => sum + one, 0);
    // FreeSASA and others get about 3000 Å².
    expect(total).toBeGreaterThan(2800);
    expect(total).toBeLessThan(3200);
    const buried = residues.flatMap((residue, i) =>
      relativeArea(residue, areas[i]!)! < 0.05 ? [residue.ref.residueNumber] : [],
    );
    // These cysteines hold the core together.
    expect(buried).toEqual(expect.arrayContaining(['4', '26', '32']));
  });

  it('measures distances between residues', () => {
    const residues = residuesOf(lysozyme, 'polymer');
    const place = (number: string) => residues.findIndex(({ ref }) => ref.residueNumber === number);
    const [trace, closest] = (['trace', 'closest'] as const).map((how) =>
      distancesBetween(residues, how),
    ) as [Float32Array, Float32Array];
    const read = (map: Float32Array, a: string, b: string) =>
      map[place(a) * residues.length + place(b)]!;
    // Neighbours are 3.8 Å apart, and a bond between sulfurs is about 2 Å long.
    expect(read(trace, '50', '51')).toBeCloseTo(3.8, 0);
    expect(read(closest, '6', '127')).toBeLessThan(2.5);
    expect(read(trace, '6', '127')).toBe(read(trace, '127', '6'));
    expect(read(closest, '6', '6')).toBe(0);
  });
});
