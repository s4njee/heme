import { beforeAll, describe, expect, it } from 'vitest';
import { parseCommand, readScript } from '../../src/commands/parser';
import { COMMANDS } from '../../src/commands/registry';
import type { Param } from '../../src/commands/types';
import { Atoms } from '../../src/engine/molstar/structure/atoms';
import { select, type Selectable } from '../../src/engine/molstar/structure/evaluate';
import { parseSelection } from '../../src/selection/parser';
import { loadFixture } from './load-fixture';

/**
 * What PyMOL tutorials have people type (E15-S3). The numbers were counted from the files' atom
 * tables with a script that shares no code with the parser or the evaluator. They are written
 * out here, so that a change to either shows. selection-corpus.test.ts compares atom by atom.
 */
const COUNTS: Readonly<Record<string, readonly (readonly [expression: string, atoms: number])[]>> =
  {
    '1lyz': [
      ['polymer', 1001],
      ['r. hoh', 101],
      ['solvent', 101],
      ['name ca', 129],
      ['n. CA and i. 1-10', 10],
      ['resi 35+52', 17],
      ['resi 35+52 and not name n+c+o', 11],
      ['(resi 35,52 and sidechain)', 9],
      ['resn CYS and name SG', 8],
      ['cys/sg', 8],
      ['resn trp+tyr+phe', 153],
      ['resn TRP+TYR+PHE and not backbone', 105],
      ['resn ARG+LYS+HIS and name CA', 18],
      ['resn ASP+GLU and n. CA', 9],
      ['resi 100-', 340],
      ['i. 1:10 and backbone', 40],
      ['byres (polymer within 5 of (resi 35 and name CD))', 63],
      ['br. all w. 5 of (i. 35 & n. CD)', 64],
      ['solvent within 3.5 of polymer', 60],
      ['elem S', 10],
      ['elem N+O and sidechain', 119],
      ['not (resn HOH or backbone)', 484],
    ],
    '4ins': [
      ['chain A', 194],
      ['chain A+B and polymer', 419],
      ['c. B+D & n. CA', 60],
      ['elem ZN', 2],
      ['metals', 2],
      ['inorganic', 2],
      ['hetatm and not solvent', 2],
      ['resn HIS and name NE2', 4],
      ['resn HIS and name NE2 within 3 of elem ZN', 2],
      ['chain A and resn CYS and name SG', 4],
      ['chain B and polymer within 4 of (chain D and polymer)', 47],
      ["alt ''", 1134],
      ["not alt ''+A", 24],
      ['q < 1', 185],
      ['b > 40 and polymer', 64],
    ],
    '1bna': [
      ['polymer', 486],
      ['chain A and polymer', 243],
      ['resn DA+DT', 164],
      ['resn DG+DC and name P', 14],
      ["name O5'", 24],
      ["name C1'+C2'+C3'+C4'+O4'", 120],
      ['name P+OP1+OP2', 66],
      ['chain A and resi 6 or chain B and resi 19', 41],
    ],
    '1crn': [
      ['resn CYS', 36],
      ['name N+CA+C+O', 184],
      ['resi 7-19 and name CA', 13],
      ['elem C and not resn PRO', 177],
    ],
    '4hhb': [
      ['chain A+C and name CA', 282],
      ['organic', 172],
      ['organic and elem N', 16],
      ['elem FE', 4],
      ['/4hhb//A/87/NE2', 1],
      ['A/87+58/NE2', 2],
      ['4hhb//A//CA', 141],
      ['*////CA', 574],
      ['his/ne2', 38],
      ['A/HIS`87/NE2', 1],
      ['resn HIS and name NE2 within 2.5 of elem FE', 4],
      ['byres (polymer within 5 of (organic and chain A))', 195],
      ['organic around 5 and polymer', 343],
      ['(chain A and polymer) within 4 of (chain B and polymer)', 51],
      ['chain A and polymer within 4 of (chain B and polymer)', 51],
    ],
    '1d3z': [
      ['polymer', 1231],
      ['hydrogens', 629],
      ['not hydrogens', 602],
      ['resi 48 and name NZ', 1],
    ],
  };

describe.each(Object.entries(COUNTS))('selections from tutorials on %s', (name, expressions) => {
  let object: Selectable;
  beforeAll(async () => {
    const structure = await loadFixture(name);
    object = { name, structure, enabled: true, states: 1, shown: () => [] };
  });
  it.each(expressions)('%s', (expression, atoms) => {
    expect(Atoms.size(select(expression, [object])[0]!)).toBe(atoms);
  });
});

/** Whole sessions, with the names of the commands they should be read as. */
const SCRIPTS: readonly { title: string; script: string; commands: string }[] = [
  {
    title: 'a figure of a binding site',
    script: `
      # Hemoglobin, with one heme and what is around it
      fetch 4hhb, async=0
      hide everything
      show cartoon, chain A
      color grey80, chain A and elem C
      select heme, organic and chain A
      select site, byres polymer within 5 of heme
      show sticks, heme or (site and not name N+C+O)
      util.cbag site
      util.cbay heme
      dist polar, heme, site, mode=2
      hide labels, polar
      set cartoon_transparency, 0.5
      set stick_radius=0.15
      bg_color white
      orient heme
      zoom heme, 4
      ray 1200, 900
      png site.png, dpi=300`,
    commands: `fetch hide show color select select show util.cbag util.cbay distance hide set set
      bg_color orient zoom ray png`,
  },
  {
    title: 'colouring by structure and by number',
    script: `
      as cartoon; color red, ss h; color yellow, ss s; color green, ss l+''
      util.cbss 4hhb, cyan, magenta, salmon
      spectrum count, rainbow, name CA
      spectrum b, blue_white_red, polymer, minimum=10, maximum=60
      set_color mine, [0.2, 0.6, 0.9]
      color mine, (chain B and resi 1-10+20)`,
    commands: 'as color color color util.cbss spectrum spectrum set_color color',
  },
  {
    title: 'measuring',
    script: `
      distance iron, /4hhb//A/87/NE2, /4hhb//A/142/FE
      angle bend, A/87/N, A/87/CA, A/87/C
      dihedral phi, A/86/C, A/87/N, A/87/CA, A/87/C
      set dash_color, yellow
      label n. CA and i. 87 and c. A, "%s-%s" % (resn, resi)
      label A/58/CA, resn+resi`,
    commands: 'distance angle dihedral set label label',
  },
  {
    title: 'comparing two structures',
    script: `
      fetch 1mbn
      create alpha, 4hhb and chain A
      align 1mbn and name CA, \\
        alpha and name CA
      super 1mbn, alpha
      rms_cur 1mbn////CA, alpha////CA
      disable 4hhb
      group globins, 1mbn alpha
      delete iron`,
    commands: 'fetch create align super rms_cur disable group delete',
  },
  {
    title: 'cleaning up, crystal neighbours and scenes',
    script: `
      remove solvent
      remove (hydro)
      remove not alt ''+A
      h_add organic
      symexp near, 4hhb, (4hhb), 5
      show cell
      turn y, 90
      clip near, -5
      scene F1, store
      scene F1
      save chainA.pdb, chain A
      @figure.pml`,
    commands: 'remove remove remove h_add symexp show turn clip scene scene save run',
  },
];

/** `hide labels` also takes the name of a measurement, here `polar`. */
const NAMES = ['4hhb', '1mbn', 'alpha', 'heme', 'site', 'polar'];
const isSelection = ({ name }: Param) => /^(selection\d?|mobile|target)$/.test(name);

describe('scripts from tutorials', () => {
  it.each(SCRIPTS)('$title', ({ script, commands }) => {
    const parsed = readScript(script).map(({ text }) => parseCommand(text));
    expect(parsed.map(({ name }) => name)).toEqual(commands.trim().split(/\s+/));
    for (const { name, args } of parsed) {
      const params = COMMANDS[name].params as readonly Param[];
      for (const param of params.filter(isSelection)) {
        const text = (args as Record<string, string | undefined>)[param.name];
        if (text) expect(() => parseSelection(text, NAMES), text).not.toThrow();
      }
    }
  });
});

describe('PyMOL commands that Heme leaves out', () => {
  it.each([
    ['cealign 4hhb, 1mbn', 'Use super.'],
    ['rotate x, 45', 'Use turn'],
    ['translate [10,0,0], chain A', 'Use move'],
    ['fit mol1, mol2', 'Use align.'],
    ['phi_psi 4hhb', 'Use dihedral.'],
    ["alter resi 1-10, ss='H'", 'only read what is in a file'],
    ['cmd.color("red", "chain A")', 'not Python'],
  ])('%s', (line, advice) => expect(() => parseCommand(line)).toThrow(advice));
});
