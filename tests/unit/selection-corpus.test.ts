import type { Structure } from 'molstar/lib/mol-model/structure';
import { StructureElement, StructureProperties as P } from 'molstar/lib/mol-model/structure';
import { beforeAll, describe, expect, it } from 'vitest';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { select, type Selectable } from '../../src/engine/molstar/structure/evaluate';
import { loadFixture, selectIn } from './load-fixture';

/**
 * Selections on 4HHB, compared atom by atom with plain predicates that share no code with the
 * parser or the evaluator (E15-S3). They were written in M0, before either existed, to judge
 * Mol*'s PyMOL transpiler; docs/spike-m0.md has its results.
 */
interface Atom {
  index: number;
  chain: string;
  resn: string;
  resi: number;
  name: string;
  elem: string;
  b: number;
  q: number;
  alt: string;
  het: boolean;
  x: number;
  y: number;
  z: number;
  residue: string;
  polymer: boolean;
}

type Reference = (atoms: Atom[]) => Atom[];
const where =
  (test: (a: Atom) => boolean): Reference =>
  (atoms) =>
    atoms.filter(test);
const near = (a: Atom, b: Atom, r: number) =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= r * r;
const within = (atoms: Atom[], of: Atom[], r: number) =>
  atoms.filter((a) => of.some((b) => near(a, b, r)));
const byres = (atoms: Atom[], some: Atom[]) => {
  const residues = new Set(some.map((a) => a.residue));
  return atoms.filter((a) => residues.has(a.residue));
};
const heme = (a: Atom) => a.resn === 'HEM';
const isBackbone = (a: Atom) => a.polymer && ['N', 'CA', 'C', 'O', 'OXT'].includes(a.name);
const minus = (all: Atom[], some: Atom[]) => all.filter((a) => !some.includes(a));

const CORPUS: readonly [expression: string, reference: Reference][] = [
  ['all', where(() => true)],
  ['none', where(() => false)],
  ['chain A', where((a) => a.chain === 'A')],
  ['chain A+B', where((a) => 'AB'.includes(a.chain))],
  ['resi 87', where((a) => a.resi === 87)],
  ['resi 10-20', where((a) => a.resi >= 10 && a.resi <= 20)],
  ['resi 10-20+30', where((a) => (a.resi >= 10 && a.resi <= 20) || a.resi === 30)],
  ['resn HIS', where((a) => a.resn === 'HIS')],
  ['resn HIS+PHE', where((a) => ['HIS', 'PHE'].includes(a.resn))],
  ['name CA', where((a) => a.name === 'CA')],
  ['name CA+CB', where((a) => ['CA', 'CB'].includes(a.name))],
  ['elem FE', where((a) => a.elem === 'FE')],
  ['elem N+O', where((a) => ['N', 'O'].includes(a.elem))],
  ['b > 50', where((a) => a.b > 50)],
  ['b < 10', where((a) => a.b < 10)],
  ['q < 1', where((a) => a.q < 1)],
  ['chain A and name CA', where((a) => a.chain === 'A' && a.name === 'CA')],
  ['chain A or chain B', where((a) => 'AB'.includes(a.chain))],
  ['not chain A', where((a) => a.chain !== 'A')],
  ['(chain A or chain B) and resn HEM', where((a) => 'AB'.includes(a.chain) && heme(a))],
  [
    'chain A and not (name N+C+O)',
    where((a) => a.chain === 'A' && !['N', 'C', 'O'].includes(a.name)),
  ],
  ['c. A & n. CA', where((a) => a.chain === 'A' && a.name === 'CA')],
  ['r. HEM', where(heme)],
  ['i. 87', where((a) => a.resi === 87)],
  ['e. FE', where((a) => a.elem === 'FE')],
  ['chain A | chain B', where((a) => 'AB'.includes(a.chain))],
  ['!chain A', where((a) => a.chain !== 'A')],
  ['A/87/CA', where((a) => a.chain === 'A' && a.resi === 87 && a.name === 'CA')],
  ['A/87/', where((a) => a.chain === 'A' && a.resi === 87)],
  ['polymer', where((a) => a.polymer)],
  ['polymer.protein', where((a) => a.polymer)],
  ['organic', where(heme)],
  ['inorganic', where((a) => a.resn === 'PO4')],
  ['solvent', where((a) => a.resn === 'HOH')],
  ['hetatm', where((a) => a.het)],
  ['hydrogens', where((a) => a.elem === 'H')],
  ['backbone', where(isBackbone)],
  ['sidechain', where((a) => a.polymer && !isBackbone(a))],
  ['resn HEM around 4', (all) => minus(within(all, all.filter(heme), 4), all.filter(heme))],
  ['resn HEM expand 4', (all) => within(all, all.filter(heme), 4)],
  [
    'polymer within 4 of resn HEM',
    (all) =>
      within(
        all.filter((a) => a.polymer),
        all.filter(heme),
        4,
      ),
  ],
  [
    'byres (polymer within 4 of resn HEM)',
    (all) =>
      byres(
        all,
        within(
          all.filter((a) => a.polymer),
          all.filter(heme),
          4,
        ),
      ),
  ],
  [
    'byres name FE',
    (all) =>
      byres(
        all,
        all.filter((a) => a.name === 'FE'),
      ),
  ],
  ['bychain resn HEM', where(() => true)],
];

let structure: Structure;
let atoms: Atom[];

beforeAll(async () => {
  structure = await loadFixture('4hhb');
  atoms = [];
  Atoms.forEachLocation(Atoms.all(structure), (l: StructureElement.Location) => {
    atoms.push({
      index: l.element,
      chain: P.chain.auth_asym_id(l),
      resn: P.atom.auth_comp_id(l),
      resi: P.residue.auth_seq_id(l),
      name: P.atom.auth_atom_id(l),
      elem: String(P.atom.type_symbol(l)),
      b: P.atom.B_iso_or_equiv(l),
      q: P.atom.occupancy(l),
      alt: P.atom.label_alt_id(l),
      het: P.residue.group_PDB(l) === 'HETATM',
      x: P.atom.x(l),
      y: P.atom.y(l),
      z: P.atom.z(l),
      residue: P.residue.key(l).toString(),
      polymer: P.entity.type(l) === 'polymer',
    });
  });
});

const residueIs = (chain: string, resi: number) => (a: Atom) =>
  a.chain === chain && a.resi === resi;
const MORE: typeof CORPUS = [
  [
    'byres polymer within 4 of resn HEM and chain A',
    (all) => {
      const hemeA = all.filter((a) => heme(a) && a.chain === 'A');
      return byres(all, within(all.filter((a) => a.polymer), hemeA, 4)); // prettier-ignore
    },
  ],
  [
    'polymer beyond 10 of resn HEM',
    (all) => {
      const polymer = all.filter((a) => a.polymer);
      return minus(polymer, within(polymer, all.filter(heme), 10));
    },
  ],
  [
    'chain A near_to 5 of (chain A and resi 87)',
    (all) => {
      const his = all.filter(residueIs('A', 87));
      return minus(within(all.filter((a) => a.chain === 'A'), his, 5), his); // prettier-ignore
    },
  ],
  ['resn HEM expand 0', where(heme)],
  ['name CA around 100', where((a) => a.name !== 'CA')],
  ['chain A - polymer', where((a) => a.chain === 'A' && !a.polymer)],
  ['/4hhb//B/63+92/NE2', where((a) => a.chain === 'B' && [63, 92].includes(a.resi) && a.name === 'NE2')], // prettier-ignore
  ['name C* and resn HEM', where((a) => a.name.startsWith('C') && heme(a))],
  ['name *G*', where((a) => a.name.includes('G'))],
  ['chain b', where(() => false)],
  ['x > 0 and y <= 5.5', where((a) => a.x > 0 && a.y <= 5.5)],
  ['metals', where((a) => a.elem === 'FE')],
  // The iron holds four nitrogens of the heme and the proximal histidine, F8.
  [
    'neighbor (elem FE and chain A)',
    where((a) => a.chain === 'A' && ((heme(a) && /^N[A-D]$/.test(a.name)) || (a.resi === 87 && a.name === 'NE2'))), // prettier-ignore
  ],
  [
    'chain A and resi 87 and name NE2 extend 1',
    where((a) => (residueIs('A', 87)(a) && ['NE2', 'CD2', 'CE1'].includes(a.name)) || (a.chain === 'A' && a.name === 'FE')), // prettier-ignore
  ],
  // Whole chains, although 4HHB has stretched peptide bonds; not the heme held by the iron.
  ['bymolecule (chain A and resi 1)', where((a) => a.chain === 'A' && a.polymer)],
  ['bymolecule (chain B and resi 146)', where((a) => a.chain === 'B' && a.polymer)],
  ['bymolecule (chain A and elem FE)', where((a) => a.chain === 'A' && heme(a))],
  ['bychain (chain A and elem FE)', where((a) => a.chain === 'A')],
  ['byseg (chain A and resi 87 and name CA)', where((a) => a.chain === 'A' && a.polymer)],
  ['id 1-3', where((a) => a.index < 3)],
  [
    'byring (chain A and resi 43 and name CZ)',
    where((a) => residueIs('A', 43)(a) && /^C[GDEZ]/.test(a.name)),
  ],
  ['byring (chain A and resi 43 and name CA)', where(() => false)],
];

describe('PyMOL selections on 4HHB', () => {
  it.each([...CORPUS, ...MORE])('%s', (expression, reference) => {
    const selected: number[] = [];
    Atoms.forEachLocation(selectIn(structure, expression), (l) => void selected.push(l.element));
    const expected = reference(atoms).map((a) => a.index);
    expect(selected.toSorted((a, b) => a - b)).toEqual(expected.toSorted((a, b) => a - b));
  });
});

describe('several objects', () => {
  let objects: Selectable[];
  beforeAll(async () => {
    const names = ['4hhb', '1crn', '1bna'];
    const structures = await Promise.all(names.map((name) => loadFixture(name)));
    objects = names.map((name, i) => {
      const shown = i === 1 ? [] : [selectIn(structures[i]!, 'chain A')];
      return {
        name,
        structure: structures[i]!,
        enabled: name !== '1bna',
        states: name === '1crn' ? 5 : 1,
        shown: () => shown,
      };
    });
  });

  it.each([
    ['1crn', [0, 327, 0]],
    ['1crn or 1bna', [0, 327, 566]],
    ['1*', [0, 327, 566]],
    ['not 4hhb', [0, 327, 566]],
    ['byobject (4hhb and elem FE)', [4779, 0, 0]],
    ['bychain (1crn and resi 1)', [0, 327, 0]],
    ['1crn within 1000 of 4hhb', [0, 327, 0]],
    ['state 1', [4779, 327, 566]],
    ['state 5', [0, 327, 0]],
    ['polymer.nucleic', [0, 0, 486]],
    ['polymer.protein', [4384, 327, 0]],
    ['enabled', [4779, 327, 0]],
    // Chain A of 4hhb is shown; 1crn is on but shows nothing; 1bna is turned off.
    ['visible', [1168, 0, 0]],
    // From the file: helices 7-19 and 23-30, strands 1-4 and 32-35.
    ['1crn and ss H and name CA', [0, 21, 0]],
    ['1crn and ss S and name CA', [0, 8, 0]],
    ['1bna and ss H+S+L', [0, 0, 0]],
    // Eleven backbone atoms for each of 24 nucleotides, less a phosphate at each 5′ end.
    ['1bna and backbone', [0, 0, 24 * 11 - 6]],
    ['neighbor (1crn and name SG)', [0, 6, 0]],
    ['1crn and name SG and bound_to name SG', [0, 6, 0]],
  ])('%s', (text, expected) => {
    expect(select(text, objects).map((atoms) => Atoms.size(atoms))).toEqual(expected);
  });
});
