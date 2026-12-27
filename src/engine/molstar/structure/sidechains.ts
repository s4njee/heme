import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Rotamer } from '../../types';

/**
 * Side chains as internal coordinates, and the shapes they are usually found in (E13-S10).
 *
 * Nothing here knows about Mol*: given a backbone, it says where the atoms of another amino acid
 * would go. The geometry is the usual ideal one — bond lengths and angles from small-molecule
 * crystals — so what comes out is a model of the shape, never a prediction of whether it is right.
 */

/** One atom of a side chain, placed from three that are there already. */
export interface SideChainAtom {
  readonly name: string;
  readonly element: string;
  /** The three atoms it hangs from: the one it is bonded to first. */
  readonly from: readonly [string, string, string];
  /** In ångströms. */
  readonly length: number;
  /** At `from[0]`, in degrees. */
  readonly angle: number;
  /** Which χ it turns with, counting from 1, or nothing for an atom that doesn't turn. */
  readonly chi?: number;
  /** Added to that χ, or the whole dihedral where there is no χ. In degrees. */
  readonly turn?: number;
}

const atom = (
  name: string,
  from: readonly [string, string, string],
  length: number,
  angle: number,
  chi?: number,
  turn?: number,
): SideChainAtom => ({
  name,
  element: name.charAt(0),
  from,
  length,
  angle,
  ...(chi === undefined ? {} : { chi }),
  ...(turn === undefined ? {} : { turn }),
});

const BACK = ['CB', 'CA', 'N'] as const;
const FROM_CB = ['CG', 'CB', 'CA'] as const;

/** The 20 amino acids, each as the atoms after CB. CB itself is built from the backbone. */
export const SIDE_CHAINS: Readonly<Record<string, readonly SideChainAtom[]>> = {
  GLY: [],
  ALA: [],
  SER: [atom('OG', BACK, 1.417, 110.8, 1)],
  CYS: [atom('SG', BACK, 1.808, 114.0, 1)],
  THR: [atom('OG1', BACK, 1.433, 109.6, 1), atom('CG2', BACK, 1.521, 110.5, 1, -120)],
  VAL: [atom('CG1', BACK, 1.521, 110.5, 1), atom('CG2', BACK, 1.521, 110.5, 1, 122)],
  LEU: [
    atom('CG', BACK, 1.53, 116.3, 1),
    atom('CD1', FROM_CB, 1.521, 110.7, 2),
    atom('CD2', FROM_CB, 1.521, 110.7, 2, 122),
  ],
  ILE: [
    atom('CG1', BACK, 1.53, 110.4, 1),
    atom('CG2', BACK, 1.521, 110.5, 1, -122),
    atom('CD1', ['CG1', 'CB', 'CA'], 1.513, 113.8, 2),
  ],
  MET: [
    atom('CG', BACK, 1.52, 114.1, 1),
    atom('SD', FROM_CB, 1.803, 112.7, 2),
    atom('CE', ['SD', 'CG', 'CB'], 1.791, 100.9, 3),
  ],
  PRO: [atom('CG', BACK, 1.492, 104.5, 1), atom('CD', FROM_CB, 1.503, 105.5, 2)],
  PHE: [
    atom('CG', BACK, 1.502, 113.8, 1),
    atom('CD1', FROM_CB, 1.384, 120.7, 2),
    atom('CD2', FROM_CB, 1.384, 120.7, 2, 180),
    atom('CE1', ['CD1', 'CG', 'CB'], 1.382, 120.7, undefined, 180),
    atom('CE2', ['CD2', 'CG', 'CB'], 1.382, 120.7, undefined, 180),
    atom('CZ', ['CE1', 'CD1', 'CG'], 1.382, 120.0, undefined, 0),
  ],
  TYR: [
    atom('CG', BACK, 1.512, 113.9, 1),
    atom('CD1', FROM_CB, 1.389, 120.8, 2),
    atom('CD2', FROM_CB, 1.389, 120.8, 2, 180),
    atom('CE1', ['CD1', 'CG', 'CB'], 1.382, 121.1, undefined, 180),
    atom('CE2', ['CD2', 'CG', 'CB'], 1.382, 121.1, undefined, 180),
    atom('CZ', ['CE1', 'CD1', 'CG'], 1.378, 119.6, undefined, 0),
    atom('OH', ['CZ', 'CE1', 'CD1'], 1.376, 119.9, undefined, 180),
  ],
  TRP: [
    atom('CG', BACK, 1.498, 113.6, 1),
    atom('CD1', FROM_CB, 1.365, 126.9, 2),
    atom('CD2', FROM_CB, 1.433, 126.7, 2, 180),
    atom('NE1', ['CD1', 'CG', 'CB'], 1.375, 110.2, undefined, 180),
    atom('CE2', ['NE1', 'CD1', 'CG'], 1.371, 109.0, undefined, 0),
    atom('CE3', ['CD2', 'CG', 'CB'], 1.398, 133.9, undefined, 0),
    atom('CZ2', ['CE2', 'NE1', 'CD1'], 1.394, 132.8, undefined, 180),
    atom('CZ3', ['CE3', 'CD2', 'CG'], 1.382, 118.6, undefined, 180),
    atom('CH2', ['CZ2', 'CE2', 'NE1'], 1.368, 117.5, undefined, 180),
  ],
  HIS: [
    atom('CG', BACK, 1.492, 113.8, 1),
    atom('ND1', FROM_CB, 1.38, 122.7, 2),
    atom('CD2', FROM_CB, 1.354, 131.0, 2, 180),
    atom('CE1', ['ND1', 'CG', 'CB'], 1.32, 109.0, undefined, 180),
    atom('NE2', ['CD2', 'CG', 'CB'], 1.374, 107.2, undefined, 180),
  ],
  ASN: [
    atom('CG', BACK, 1.516, 112.6, 1),
    atom('OD1', FROM_CB, 1.231, 120.8, 2),
    atom('ND2', FROM_CB, 1.328, 116.4, 2, 180),
  ],
  ASP: [
    atom('CG', BACK, 1.516, 112.6, 1),
    atom('OD1', FROM_CB, 1.249, 118.4, 2),
    atom('OD2', FROM_CB, 1.249, 118.4, 2, 180),
  ],
  GLN: [
    atom('CG', BACK, 1.52, 114.1, 1),
    atom('CD', FROM_CB, 1.516, 112.6, 2),
    atom('OE1', ['CD', 'CG', 'CB'], 1.231, 120.8, 3),
    atom('NE2', ['CD', 'CG', 'CB'], 1.328, 116.4, 3, 180),
  ],
  GLU: [
    atom('CG', BACK, 1.52, 114.1, 1),
    atom('CD', FROM_CB, 1.516, 112.6, 2),
    atom('OE1', ['CD', 'CG', 'CB'], 1.249, 118.4, 3),
    atom('OE2', ['CD', 'CG', 'CB'], 1.249, 118.4, 3, 180),
  ],
  LYS: [
    atom('CG', BACK, 1.52, 114.1, 1),
    atom('CD', FROM_CB, 1.52, 111.3, 2),
    atom('CE', ['CD', 'CG', 'CB'], 1.52, 111.3, 3),
    atom('NZ', ['CE', 'CD', 'CG'], 1.489, 111.9, 4),
  ],
  ARG: [
    atom('CG', BACK, 1.52, 114.1, 1),
    atom('CD', FROM_CB, 1.52, 111.3, 2),
    atom('NE', ['CD', 'CG', 'CB'], 1.461, 112.0, 3),
    atom('CZ', ['NE', 'CD', 'CG'], 1.329, 124.2, 4),
    atom('NH1', ['CZ', 'NE', 'CD'], 1.326, 120.0, undefined, 0),
    atom('NH2', ['CZ', 'NE', 'CD'], 1.326, 120.0, undefined, 180),
  ],
};

export const AMINO_ACIDS = Object.keys(SIDE_CHAINS);

/** How many χ angles a side chain turns on. */
export function chiCount(component: string): number {
  const atoms = SIDE_CHAINS[component.toUpperCase()] ?? [];
  return atoms.reduce((most, one) => Math.max(most, one.chi ?? 0), 0);
}

/**
 * The central values of the Top8000 rotamer library (Hintze, Lewis, Richardson and Richardson,
 * 2016), which succeeds the penultimate library: each line is a name, how often it is seen in
 * percent, and the mean χ angles. For arginine and lysine, which have dozens, only those seen at
 * least 1% of the time are listed, since a longer list is of no use to choose from.
 */
const LIBRARY: Readonly<Record<string, readonly string[]>> = {
  SER: ['p 48.44 66', 'm 28.30 -64', 't 22.97 179'],
  CYS: ['m 55.67 -65', 't 26.33 -178', 'p 17.73 65'],
  THR: ['p 48.14 61', 'm 44.64 -60', 't 6.91 -173'],
  VAL: ['t 75.56 176', 'm 17.94 -62', 'p 6.20 65'],
  LEU: [
    'mt 64.54 -66 174',
    'tp 30.12 -177 63',
    'mp 2.36 -77 72',
    'tt 1.37 -172 153',
    'pp 0.45 61 83',
    'mm 0.42 -83 -64',
    'pt 0.33 73 165',
    'tm 0.12 -172 -75',
  ],
  ILE: [
    'mt 62.03 -63 169',
    'mm 15.70 -59 -61',
    'pt 12.33 62 170',
    'tt 5.81 -170 167',
    'tp 2.61 -167 66',
    'mp 0.87 -63 89',
    'pp 0.35 58 84',
  ],
  MET: [
    'mmm 19.97 -66 -61 -69',
    'mtp 16.76 -67 177 70',
    'mtm 11.02 -66 -178 -74',
    'mtt 9.18 -67 180 -177',
    'ttp 7.42 -178 179 72',
    'tpp 6.78 -175 64 72',
    'ttm 6.69 -175 180 -72',
    'mmt 3.55 -65 -64 172',
    'ttt 3.39 -177 177 176',
    'mmp 3.10 -65 -62 102',
    'ptp 2.41 65 -176 73',
    'tpt 2.31 -173 66 -156',
    'ptm 2.23 65 179 -72',
    'tmm 1.64 -177 -82 -72',
    'ptt 1.55 65 -178 179',
    'mpp 0.44 -77 73 74',
    'ppp 0.30 61 79 71',
    'pmm 0.25 73 -69 -69',
    'mpt 0.20 -70 74 167',
    'tmt 0.20 -179 -86 174',
    'pp-130 0.16 64 82 -154',
    'mpm 0.08 -77 64 -102',
    'pmt 0.04 71 -75 -162',
  ],
  // Proline's ring closes on the backbone, so its third angle follows from the first two.
  PRO: ['Cg_exo 50.62 -25 36', 'Cg_endo 49.05 27 -34'],
  PHE: ['m-80 47.38 -67 -81', 't80 34.27 -178 76', 'p90 11.17 64 -90', 'm-10 6.89 -68 -15'],
  TYR: ['m-80 48.01 -67 -81', 't80 34.53 -178 76', 'p90 11.57 64 -90', 'm-10 5.55 -68 -15'],
  TRP: [
    'm100 33.76 -67 97',
    't60 18.09 -179 65',
    't-100 15.46 -177 -103',
    'm-10 11.73 -68 -7',
    'p-90 10.35 62 -89',
    'p90 5.19 60 88',
    'm-90 5.13 -68 -89',
  ],
  HIS: [
    'm-70 31.73 -64 -75',
    't70 17.01 -178 74',
    'm90 13.14 -66 88',
    't-90 11.93 -173 -87',
    'm170 9.05 -68 171',
    'p-80 7.39 65 -81',
    'p90 5.01 62 87',
    't-170 4.47 -173 -167',
  ],
  ASN: [
    'm-40 49.01 -70 -42',
    't0 29.10 -171 -1',
    'p0 14.00 64 7',
    'm110 7.46 -64 115',
    't160 0.11 -161 164',
  ],
  ASP: ['m-30 51.48 -69 -29', 't0 23.65 -172 -2', 'p0 16.24 63 -2', 't70 8.33 -174 74'],
  GLN: [
    'mt0 38.71 -67 179 -4',
    'tt0 18.69 -176 178 2',
    'mm-40 16.05 -64 -66 -39',
    'tp40 9.75 -177 66 41',
    'pt0 5.08 65 -177 -3',
    'mp10 3.25 -67 82 17',
    'mm110 3.09 -65 -63 109',
    'tp-100 1.44 -177 62 -105',
    'pm20 1.31 70 -84 17',
    'pp30 0.48 63 84 30',
    'tm-30 1.47 -172 -86 -29',
    'mp-120 0.23 -73 69 -120',
    'tm130 0.15 -172 -76 127',
  ],
  GLU: [
    'mt-10 36.58 -67 179 -7',
    'tt0 23.69 -177 178 1',
    'mm-30 15.80 -66 -67 -32',
    'tp30 8.03 -178 65 26',
    'mp0 6.39 -67 83 3',
    'pt0 4.87 65 -177 1',
    'pm20 2.58 69 -85 16',
    'tm-30 1.50 -170 -83 -29',
    'pp20 0.28 61 86 20',
  ],
  LYS: [
    'mttt 24.68 -68 -179 -179 179',
    'tttt 14.48 -175 177 180 -180',
    'mmtt 9.01 -62 -67 -177 -178',
    'mttm 5.25 -67 -178 -177 -67',
    'mttp 4.06 -66 -179 176 67',
    'pttt 3.98 65 -178 -179 -180',
    'mtpt 3.90 -69 174 71 175',
    'mtmt 3.77 -67 -173 -74 -175',
    'tttp 3.54 -178 175 174 66',
    'tptt 3.53 -179 69 176 177',
    'tttm 3.38 -176 178 -176 -67',
    'ttpt 2.54 -178 175 73 175',
    'mmtm 2.09 -60 -66 -173 -69',
    'ttmt 1.94 -175 -177 -73 -175',
    'mmmt 1.56 -63 -64 -71 -177',
    'mmtp 1.33 -61 -69 180 68',
    'mtmm 1.22 -64 -177 -70 -66',
    'tptp 1.17 -180 67 174 66',
    'mtpp 1.13 -69 177 70 68',
  ],
  ARG: [
    'mtt180 9.90 -67 180 -179 177',
    'mtm-85 6.14 -68 -172 -64 -88',
    'mtt-85 6.13 -67 -179 -176 -89',
    'mtp180 5.40 -66 179 66 -172',
    'mtm180 5.19 -66 179 -67 173',
    'mtt90 5.30 -68 180 179 91',
    'ttt180 5.04 -176 176 179 179',
    'ttp80 4.09 -177 180 63 83',
    'mtp85 4.00 -66 178 65 88',
    'ttm-80 3.24 -174 179 -65 -85',
    'mmt-90 3.08 -64 -69 -175 -91',
    'ttp-170 3.31 -175 179 67 -171',
    'ttt-90 2.98 -177 178 -178 -90',
    'ttm170 2.84 -177 177 -68 171',
    'mmt180 2.59 -62 -68 -177 -176',
    'ttt90 2.28 -176 176 176 87',
    'mmm-85 2.20 -63 -68 -61 -86',
    'mmm160 2.05 -62 -66 -64 163',
    'tpt170 1.78 -179 66 178 171',
    'ptt180 1.77 65 -177 -180 179',
    'ptt90 1.76 65 179 177 88',
    'mtm110 1.68 -68 -177 -69 113',
    'ptt-90 1.57 66 -175 -177 -87',
    'ttm110 1.56 -175 179 -64 113',
    'tpt90 1.41 179 66 179 86',
    'ttp-110 1.34 -175 177 65 -113',
    'mmt90 1.22 -61 -68 179 90',
    'ptm160 1.08 63 -179 -67 165',
    'tpp-160 1.07 179 66 65 -168',
    'mtp-110 1.01 -65 179 66 -110',
  ],
};

const ROTAMERS: ReadonlyMap<string, readonly Rotamer[]> = new Map(
  Object.entries(LIBRARY).map(([component, lines]) => [
    component,
    lines
      .map((line) => {
        const [name, frequency, ...chis] = line.split(' ') as [string, string, ...string[]];
        return {
          name,
          frequency: Number(frequency) / 100,
          chis: chis.map(Number),
        };
      })
      .sort((a, b) => b.frequency - a.frequency),
  ]),
);

/** The shapes a side chain is usually found in, the most common first. */
export function rotamersOf(component: string): readonly Rotamer[] {
  return ROTAMERS.get(component.toUpperCase()) ?? [];
}

const DEGREE = Math.PI / 180;

/**
 * Where an atom goes that is `length` from `c`, at `angle` to `b`, and turned by `dihedral` around
 * the bond between them. Known as the natural extension reference frame.
 */
export function placeAtom(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  length: number,
  angle: number,
  dihedral: number,
): Vec3 {
  const bc = Vec3.normalize(Vec3(), Vec3.sub(Vec3(), c, b));
  const ab = Vec3.sub(Vec3(), b, a);
  const across = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), ab, bc));
  const side = Vec3.cross(Vec3(), across, bc);
  const [theta, phi] = [angle * DEGREE, dihedral * DEGREE];
  const towards = Vec3.create(
    -length * Math.cos(theta),
    length * Math.sin(theta) * Math.cos(phi),
    length * Math.sin(theta) * Math.sin(phi),
  );
  const place = Vec3.clone(c);
  Vec3.scaleAndAdd(place, place, bc, towards[0]!);
  Vec3.scaleAndAdd(place, place, side, towards[1]!);
  Vec3.scaleAndAdd(place, place, across, towards[2]!);
  return place;
}

/**
 * Where the CB of an amino acid goes, from its backbone. The three bonds and the hydrogen leave
 * one place for it, which is what the improper dihedral through N says: L-amino acids all have
 * their side chain on the same side. The values are the middle ones of the fixture structures.
 */
export function placeBeta(n: Vec3, ca: Vec3, c: Vec3): Vec3 {
  return placeAtom(c, n, ca, 1.534, 109.5, -123.1);
}

/** The dihedral between four points, in degrees from -180 to 180. */
export function dihedralOf(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number {
  return (Vec3.dihedralAngle(a, b, c, d) * 180) / Math.PI;
}

/** The atoms that each χ angle of a side chain turns around, for measuring one. */
export const CHI_ATOMS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  ARG: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD'],
    ['CB', 'CG', 'CD', 'NE'],
    ['CG', 'CD', 'NE', 'CZ'],
  ],
  ASN: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'OD1'],
  ],
  ASP: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'OD1'],
  ],
  CYS: [['N', 'CA', 'CB', 'SG']],
  GLN: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD'],
    ['CB', 'CG', 'CD', 'OE1'],
  ],
  GLU: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD'],
    ['CB', 'CG', 'CD', 'OE1'],
  ],
  HIS: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'ND1'],
  ],
  ILE: [
    ['N', 'CA', 'CB', 'CG1'],
    ['CA', 'CB', 'CG1', 'CD1'],
  ],
  LEU: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD1'],
  ],
  LYS: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD'],
    ['CB', 'CG', 'CD', 'CE'],
    ['CG', 'CD', 'CE', 'NZ'],
  ],
  MET: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'SD'],
    ['CB', 'CG', 'SD', 'CE'],
  ],
  PHE: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD1'],
  ],
  PRO: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD'],
  ],
  SER: [['N', 'CA', 'CB', 'OG']],
  THR: [['N', 'CA', 'CB', 'OG1']],
  TRP: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD1'],
  ],
  TYR: [
    ['N', 'CA', 'CB', 'CG'],
    ['CA', 'CB', 'CG', 'CD1'],
  ],
  VAL: [['N', 'CA', 'CB', 'CG1']],
};

/**
 * Where every atom of a side chain goes on this backbone, by name. `chis` are in degrees; any that
 * are missing leave their atoms at the ideal dihedral of the library's most common shape.
 */
export function buildSideChain(
  component: string,
  backbone: { readonly n: Vec3; readonly ca: Vec3; readonly c: Vec3; readonly cb?: Vec3 },
  chis: readonly number[],
): Map<string, Vec3> {
  const name = component.toUpperCase();
  const places = new Map<string, Vec3>([
    ['N', backbone.n],
    ['CA', backbone.ca],
    ['C', backbone.c],
  ]);
  if (name === 'GLY') return new Map();
  const beta = backbone.cb ?? placeBeta(backbone.n, backbone.ca, backbone.c);
  places.set('CB', beta);
  const built = new Map<string, Vec3>([['CB', beta]]);
  for (const one of SIDE_CHAINS[name] ?? []) {
    const [c, b, a] = one.from.map((from) => places.get(from));
    if (!a || !b || !c) continue;
    const chi = one.chi === undefined ? 0 : (chis[one.chi - 1] ?? 180);
    const place = placeAtom(a, b, c, one.length, one.angle, chi + (one.turn ?? 0));
    places.set(one.name, place);
    built.set(one.name, place);
  }
  return built;
}
