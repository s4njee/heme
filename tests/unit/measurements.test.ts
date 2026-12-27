import { SymmetryOperator } from 'molstar/lib/mol-math/geometry';
import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Structure } from 'molstar/lib/mol-model/structure';
import { Task } from 'molstar/lib/mol-task';
import { beforeAll, describe, expect, it } from 'vitest';
import { formatValue, toCsv } from '../../src/commands/measured';
import type { MeasurementKind } from '../../src/engine';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import {
  applyLabels,
  labelOf,
  inFile,
  offsetLabels,
  placeOf,
  saveLabels,
} from '../../src/engine/molstar/structure/labels';
import {
  carryGroups,
  type Corner,
  DEFAULT_DASHES,
  describeCorner,
  draw,
  locateIn,
  middleOf,
  onlyAtom,
  pairsBetween,
  type Place,
  polarPairs,
  positionOf,
  valueOf,
} from '../../src/engine/molstar/structure/measurements';
import { polarAtoms } from '../../src/engine/molstar/structure/polar';
import { loadFixture, selectIn } from './load-fixture';

let hemoglobin: Structure;
let crambin: Structure;
let dna: Structure;
let insulin: Structure;
beforeAll(async () => {
  [hemoglobin, crambin, dna, insulin] = await Promise.all([
    loadFixture('4hhb'),
    loadFixture('1crn'),
    loadFixture('1bna'),
    loadFixture('4ins'),
  ]);
  for (const structure of [hemoglobin, crambin, dna, insulin]) {
    await Task.create('', (ctx) => polarAtoms(ctx, structure.models[0]!)).run();
  }
});

const at = (structure: Structure, selection: string): Place[] => [
  { object: 1, atoms: selectIn(structure, selection) },
];

/** What a measurement is between, and its values. */
function read(structure: Structure, groups: readonly (readonly Corner[])[], byMass = false) {
  const locate = locateIn(new Map([[1, structure]]));
  const objects = new Map([[1, { name: 'it', structure }]]);
  return groups.map((group) => ({
    name: 'one',
    kind: 'distance' as MeasurementKind,
    points: group.map((corner) => describeCorner(corner, locate, objects)),
    value: valueOf(
      'distance',
      group.map((corner) => positionOf(corner, locate, byMass)!),
    ),
  }));
}

/** As “N 11 – O 7”, whichever comes first. */
function contacts(structure: Structure, one: string, other: string, cutoff?: number): string[] {
  const pairs = polarPairs(at(structure, one), at(structure, other), cutoff);
  return read(structure, pairs).map(({ points }) =>
    points
      .map(({ chain, residueNumber, atomName }) => `${chain}${residueNumber}.${atomName}`)
      .sort()
      .join(' '),
  );
}

describe('polar contacts', () => {
  it('hold helices together, from each N–H to the C=O four residues before', () => {
    const found = contacts(crambin, 'backbone', 'backbone');
    for (const [n, o] of [
      [11, 7],
      [12, 8],
      [13, 9],
      [14, 10],
      [15, 11],
      [27, 23],
      [28, 24],
    ]) {
      expect(found).toContain([`A${n}.N`, `A${o}.O`].sort().join(' '));
    }
    // Carbon has no part in it, and nitrogens of peptides have no free electrons.
    expect(found.every((pair) => /\.N\b/.test(pair) && /\.O(XT)?\b/.test(pair))).toBe(true);
    expect(new Set(found).size).toBe(found.length);
  });
  it('pair the bases of DNA as Watson and Crick had it', () => {
    const found = contacts(dna, 'chain A and sidechain', 'chain B and sidechain');
    // A guanine and a cytosine share three, an adenine and a thymine two.
    expect(found).toEqual(
      expect.arrayContaining(['A2.N2 B23.O2', 'A2.N1 B23.N3', 'A2.O6 B23.N4', 'A5.N1 B20.N3']),
    );
    expect(found).toContain('A5.N6 B20.O4');
  });
  it('leave out what is in the same residue, or too far away', () => {
    const all = polarPairs(at(hemoglobin, 'all'), at(hemoglobin, 'all'), undefined);
    const values = read(hemoglobin, all);
    expect(values.length).toBeGreaterThan(400);
    for (const { points, value } of values) {
      const [a, b] = points.map((p) => `${p.chain}${p.residueName}${p.residueNumber}`);
      expect(a).not.toBe(b);
      expect(value).toBeLessThanOrEqual(4.1);
      const sulfur = points.some(({ atomName }) => atomName.startsWith('S'));
      if (!sulfur) expect(value).toBeLessThanOrEqual(3.5);
    }
    expect(contacts(crambin, 'all', 'all', 3).length).toBeLessThan(
      contacts(crambin, 'all', 'all').length,
    );
  });
  it('leave out what holds a metal', () => {
    const heme = 'chain A and resn HEM';
    const found = contacts(hemoglobin, heme, `chain A and not (${heme})`);
    expect(found.length).toBeGreaterThan(0);
    expect(found.join()).not.toMatch(/A142\.N[A-D]\b|A87\.NE2/);
  });
  it('say so if there are none', () => {
    expect(() => contacts(hemoglobin, 'resn HEM and elem Fe', 'polymer')).toThrow(
      'no polar contacts',
    );
  });
});

describe('distances', () => {
  it('between atoms that are near are the same with or without looking at them all', () => {
    const [one, other] = [at(hemoglobin, 'chain A and resn HEM'), at(hemoglobin, 'chain A')];
    const near = pairsBetween(one, other, 3);
    const count = (selection: string) => Atoms.size(selectIn(hemoglobin, selection));
    expect(near.length).toBeGreaterThan(0);
    expect(read(hemoglobin, near).every(({ value }) => value <= 3)).toBe(true);
    const slow: number[] = [];
    const locate = locateIn(new Map([[1, hemoglobin]]));
    const spots = [one, other].map(middleOf);
    for (const a of spots[0]!) {
      for (const b of spots[1]!) {
        const [p, q] = [a, b].map((spot) => positionOf([spot], locate, false)!);
        if (a.atom !== b.atom && Vec3.distance(p!, q!) <= 3) slow.push(1);
      }
    }
    // Within the heme each pair is there both ways around.
    const inside = pairsBetween(one, one, 3).length;
    expect(near.length).toBe(slow.length - inside);
    expect(count('chain A and resn HEM')).toBe(43);
  });
  it('can go between the centres of rings', () => {
    const rings = ['A and resi 43', 'A and resi 46'].map((residue) =>
      middleOf(at(hemoglobin, `byring (chain ${residue} and name CG)`)),
    );
    expect(rings.map((ring) => ring.length)).toEqual([6, 6]);
    const [{ points, value } = { points: [], value: 0 }] = read(hemoglobin, [rings]);
    expect(value).toBeGreaterThan(4);
    expect(points[0]).toMatchObject({ residueName: 'PHE', residueNumber: '43', atoms: 6 });
    expect(points[0]!.atomName).toBe('');
  });
  it('counts heavy atoms for more in a centre of mass', () => {
    const locate = locateIn(new Map([[1, hemoglobin]]));
    const pair = middleOf(at(hemoglobin, 'chain A and resn HEM and name FE+NA'));
    const [iron] = middleOf(at(hemoglobin, 'chain A and resn HEM and name FE'));
    const [plain, weighed] = [false, true].map((byMass) =>
      Vec3.distance(positionOf(pair, locate, byMass)!, positionOf([iron!], locate, false)!),
    );
    expect(weighed! / plain!).toBeCloseTo((2 * 14.007) / (14.007 + 55.845), 2);
  });
  it('need one atom at each corner of an angle, or their middle', () => {
    expect(() => onlyAtom(at(crambin, 'resi 1'), 'resi 1')).toThrow('selects 7 atoms');
    expect(middleOf(at(crambin, 'resi 1'))).toHaveLength(7);
  });
  it('keep the middle of what is left when atoms go', () => {
    const corner = middleOf(at(crambin, 'resi 1'));
    const single = middleOf(at(crambin, 'resi 5 and name CA'));
    const made = {
      name: 'one',
      kind: 'distance' as const,
      enabled: true,
      groups: [[corner, single]],
      byMass: false,
      dashes: DEFAULT_DASHES,
      offset: null,
    };
    const without = (gone: number) =>
      Int32Array.from({ length: 327 }, (_, atom) => (atom === gone ? -1 : atom));
    const [first] = carryGroups([made], 1, without(corner[0]!.atom));
    expect(first!.groups[0]![0]).toHaveLength(6);
    const [none] = carryGroups([made], 1, without(single[0]!.atom));
    expect(none!.groups).toHaveLength(0);
  });
});

describe('what is drawn', () => {
  const look = { kind: 'distance' as const, dashes: DEFAULT_DASHES, offset: null };
  const pair = [Vec3.create(0, 0, 0), Vec3.create(2, 0, 0)];
  it('puts a value where it was dragged, but only one that is alone', () => {
    const offset = Vec3.create(0, 3, 0);
    expect(draw({ ...look, offset }, [pair]).labels[0]!.at).toEqual(Vec3.create(1, 3, 0));
    expect(draw({ ...look, offset }, [pair, pair]).labels[0]!.at).toEqual(Vec3.create(1, 0, 0));
  });
  it('leaves the values out if asked', () => {
    const drawn = draw({ ...look, dashes: { ...DEFAULT_DASHES, labels: false } }, [pair]);
    expect(drawn.labels).toEqual([]);
    expect(drawn.paths).toHaveLength(1);
  });
});

describe('labels', () => {
  const parts = [{ property: 'resi' }] as const;
  it('stay where they were put when they say something else, and can go back', () => {
    const model = insulin.models[0]!;
    const residue = selectIn(insulin, 'chain A and resi 5');
    const whole = applyLabels(residue, parts, '4ins');
    expect(whole).toBe(1);
    const [atom] = saveLabels(model).keys();
    const saved = saveLabels(model);
    expect(offsetLabels(residue, Vec3.create(1, 2, 3))).toBe(1);
    expect(labelOf(model, atom!)!.offset).toEqual(Vec3.create(1, 2, 3));
    // Undoing goes back to the table from before.
    expect(saved.get(atom!)!.offset).toBeUndefined();
    applyLabels(residue, [{ property: 'resn' }], '4ins');
    expect(labelOf(model, atom!)).toMatchObject({ text: 'GLN', offset: [1, 2, 3] });
    offsetLabels(residue, Vec3.create(0, 0, 0));
    expect(labelOf(model, atom!)).toEqual({ text: 'GLN', level: 'residue' });
    expect(offsetLabels(selectIn(insulin, 'chain B'), Vec3.create(1, 0, 0))).toBe(0);
  });
});

describe('labels that were moved', () => {
  it('keep how far, and turn along with the copies of an assembly', () => {
    const turned = SymmetryOperator.create(
      'turned',
      Mat4.fromRotation(Mat4(), Math.PI / 2, Vec3.create(0, 0, 1))!,
    );
    const unit = crambin.units[0]!;
    const copy = unit.applyOperator(unit.id, turned);
    const atom = unit.elements[0]!;
    const label = { text: '', level: 'atom', offset: Vec3.create(0, 5, 0) } as const;
    const from = copy.conformation.position(atom, Vec3());
    const way = Vec3.sub(Vec3(), placeOf(Vec3(), copy, atom, label), from);
    [-5, 0, 0].forEach((one, i) => expect(way[i]).toBeCloseTo(one));
    [0, 5, 0].forEach((one, i) => expect(inFile(copy, way)[i]).toBeCloseTo(one));
  });
});

describe('the table', () => {
  it('is a file that spreadsheets can read', () => {
    const point = {
      object: '4hhb',
      copy: '',
      chain: 'A',
      residueName: 'HIS',
      residueNumber: '87',
      atomName: 'NE2',
      atoms: 1,
    };
    const ring = { ...point, atomName: '', atoms: 5 };
    const text = toCsv([
      { name: 'dist01', kind: 'distance', points: [point, ring], value: 2.1434 },
      { name: 'angle01', kind: 'angle', points: [point, point, point], value: 90.5 },
    ]);
    expect(text).toBe(
      [
        'name,kind,atom 1,atom 2,atom 3,value,unit',
        'dist01,distance,"HIS 87 NE2, chain A, 4hhb","middle of 5 atoms of HIS 87, chain A, 4hhb",,2.143,Å',
        'angle01,angle,"HIS 87 NE2, chain A, 4hhb","HIS 87 NE2, chain A, 4hhb","HIS 87 NE2, chain A, 4hhb",90.50,degrees',
        '',
      ].join('\r\n'),
    );
    expect(formatValue({ kind: 'dihedral', value: -57.04 })).toBe('-57.0°');
  });
});
