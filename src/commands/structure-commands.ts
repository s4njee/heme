import { describeResidue } from '../analysis/names';
import { LABEL_PROPERTIES } from '../engine';
import type {
  ComparisonSummary,
  EnsembleFit,
  MeasurementKind,
  MeasureMode,
  MeasurementSummary,
  Superposition,
} from '../engine';
import { objectName } from '../selection/names';
import { split } from './split';
import { count } from '../util/text';
import { parseExpressions } from './labels';
import { numbered, objectsIn, takenNames } from './names';
import type { CommandContext, CommandName, Registry } from './types';
import { CommandError } from './types';
import { parseNumber, parseSwitch } from './values';

const selection = { name: 'selection' } as const;

/** Longer lists push everything else out of the log. */
const MOST_LINES = 200;
/** Each state becomes an object, with a row in the panel. */
const MOST_STATES = 100;
/** Between two shapes. More take longer to draw, and nobody sees a difference. */
const USUAL_STEPS = 11;
const MOST_STEPS = 41;

/** Whether someone asked their computer for less movement. They can still start it. */
const wantsStillness = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** PyMOL's own names for measurements that weren't given one. */
const STEMS: Readonly<Record<MeasurementKind, string>> = {
  distance: 'dist',
  angle: 'angle',
  dihedral: 'dihedral',
};

/** By PyMOL's numbers, and by names that say what they do. */
const MODES: Readonly<Record<string, MeasureMode>> = {
  '0': 'atoms',
  atoms: 'atoms',
  '2': 'polar',
  polar: 'polar',
  '4': 'centers',
  centers: 'centers',
  centres: 'centers',
  mass: 'mass',
};

function parseMode(text: string | undefined, kind: MeasurementKind): MeasureMode {
  const wanted = text?.trim().toLowerCase() ?? 'atoms';
  const mode = Object.hasOwn(MODES, wanted) ? MODES[wanted]! : null;
  if (mode && (mode !== 'polar' || kind === 'distance')) return mode;
  const polar = kind === 'distance' ? '2 for polar contacts, ' : '';
  throw new CommandError(
    `mode can be 0 for atoms, ${polar}4 for the centres of the selections, or mass for their centres of mass.`,
  );
}

/**
 * PyMOL has the name first, and it can be left out only by naming all others. Here it can simply
 * be left out: `distance a, b` has two arguments, and `distance name, a, b` three.
 */
async function measure(
  { engine }: CommandContext,
  kind: MeasurementKind,
  given: readonly (string | undefined)[],
  options: { cutoff?: string; mode?: string; label?: string } = {},
): Promise<string> {
  const wanted = { distance: 2, angle: 3, dihedral: 4 }[kind];
  const args = given.filter((one) => one !== undefined);
  if (args.length < wanted) {
    throw new CommandError(`A ${kind} needs ${wanted} selections.`);
  }
  const view = await engine();
  const selections = args.slice(-wanted);
  const mode = parseMode(options.mode, kind);
  const cutoff = options.cutoff === undefined ? undefined : parseNumber(options.cutoff, 'cutoff');
  if (cutoff !== undefined && cutoff <= 0) {
    throw new CommandError('cutoff has to be more than 0 Å.');
  }
  const labels = options.label === undefined || parseSwitch(options.label);
  const stem = mode === 'polar' ? 'polar' : STEMS[kind];
  const name = args.length > wanted ? objectName(args[0]!) : numbered(stem, takenNames(view));
  const made = await view.measure(kind, name, selections, { mode, cutoff });
  if (made.dashes.labels !== labels) await view.setDashes({ labels }, name);
  return mode === 'polar'
    ? `${name}: ${count(made.values.length, 'polar contact')}, up to ${Math.max(...made.values).toFixed(1)} Å long`
    : describeMeasurement(made);
}

function describeMeasurement({ name, kind, values }: MeasurementSummary): string {
  if (kind !== 'distance') return `${name}: ${values[0]!.toFixed(1)}°`;
  if (values.length === 1) return `${name}: ${values[0]!.toFixed(2)} Å`;
  const mean = values.reduce((sum, one) => sum + one, 0) / values.length;
  return `${name}: ${count(values.length, 'distance')}, ${mean.toFixed(2)} Å on average`;
}

function describeFit({ rmsd, atoms, rejected, score }: Superposition): string {
  const parts = [`RMSD ${rmsd.toFixed(3)} Å over ${count(atoms, 'atom')}`];
  if (rejected > 0) parts.push(`${rejected} more lie too far apart and were left out`);
  if (score !== undefined) {
    parts.push(
      `TM-score ${score.toFixed(2)}, ${score > 0.5 ? 'so the fold is the same' : 'so the folds differ'}`,
    );
  }
  return `${parts.join('. ')}.`;
}

/** What `align` and `super` found, with how alike the sequences are. */
function describeComparison(result: Superposition, comparison: ComparisonSummary | null): string {
  if (!comparison) return describeFit(result);
  const { pairs } = comparison;
  const same = pairs.filter(({ identical }) => identical).length;
  const share = Math.round((100 * same) / pairs.length);
  return `${describeFit(result)} ${same} of ${count(pairs.length, 'pair')} of residues are identical (${share}%).`;
}

function describeEnsemble({ atoms, reference, rmsds }: EnsembleFit): string {
  const others = rmsds.filter((_, i) => i !== reference - 1);
  const mean = others.reduce((sum, one) => sum + one, 0) / others.length;
  const most = Math.max(...others);
  const farthest = rmsds.indexOf(most) + 1;
  return `Fitted ${count(others.length, 'state')} on state ${reference} by ${count(atoms, 'atom')}. RMSD ${mean.toFixed(2)} Å on average, and ${most.toFixed(2)} Å at most, for state ${farthest}.`;
}

/** Residues that are listed as those that move the most. */
const MOST_MOBILE = 5;

const pair = [
  { name: 'mobile', required: true },
  { name: 'target', required: true },
] as const;

type StructureCommand = Extract<
  CommandName,
  | 'distance'
  | 'angle'
  | 'dihedral'
  | 'align'
  | 'super'
  | 'morph'
  | 'pair_fit'
  | 'morph'
  | 'intra_fit'
  | 'rmsf'
  | 'rms'
  | 'rms_cur'
  | 'dss'
  | 'h_add'
  | 'symexp'
  | 'split_states'
  | 'iterate'
  | 'get_extent'
>;

export const STRUCTURE_COMMANDS: Pick<Registry, StructureCommand> = {
  distance: {
    name: 'distance',
    summary: `Measure from each atom of one selection to each of another, and draw dashed lines.
  name: what to call it, which can be left out
  cutoff: only pairs that are at most this far apart, in ångströms
  mode: 2 for polar contacts, which can be hydrogen bonds; 4 for one distance between the centres of the selections; mass for that between their centres of mass
  label: off to leave the values out of the picture`,
    example: 'distance heme_iron, /4hhb//A/87/NE2, /4hhb//A/142/FE',
    params: [
      { name: 'name', required: true, kind: 'selection' },
      { name: 'selection1' },
      { name: 'selection2' },
      { name: 'cutoff' },
      { name: 'mode', kind: ['0', '2', '4', 'mass'] },
      { name: 'label', kind: ['on', 'off'] },
    ],
    run: (context, { name, selection1, selection2, ...options }) =>
      measure(context, 'distance', [name, selection1, selection2], options),
  },
  angle: {
    name: 'angle',
    summary: `Measure the angle at the second of three atoms. The name can be left out.
  mode: 4 to measure between the centres of selections, or mass for their centres of mass`,
    example: 'angle bend, resi 87 and name N, resi 87 and name CA, resi 87 and name C',
    params: [
      { name: 'name', required: true, kind: 'selection' },
      { name: 'selection1', required: true },
      { name: 'selection2', required: true },
      { name: 'selection3' },
      { name: 'mode', kind: ['0', '4', 'mass'] },
    ],
    run: (context, { name, selection1, selection2, selection3, mode }) =>
      measure(context, 'angle', [name, selection1, selection2, selection3], { mode }),
  },
  dihedral: {
    name: 'dihedral',
    summary: `Measure how far the bond between the middle two of four atoms is twisted, such as φ or ψ. The name can be left out.
  mode: 4 to measure between the centres of selections, or mass for their centres of mass`,
    example:
      'dihedral phi, resi 86 and name C, resi 87 and name N, resi 87 and name CA, resi 87 and name C',
    params: [
      { name: 'name', required: true, kind: 'selection' },
      { name: 'selection1', required: true },
      { name: 'selection2', required: true },
      { name: 'selection3', required: true },
      { name: 'selection4' },
      { name: 'mode', kind: ['0', '4', 'mass'] },
    ],
    run: (context, { name, selection1, selection2, selection3, selection4, mode }) =>
      measure(context, 'dihedral', [name, selection1, selection2, selection3, selection4], {
        mode,
      }),
  },
  align: {
    name: 'align',
    summary: `Move an object so that it fits on another one with a similar sequence.
  cutoff: leave out pairs of atoms that lie more than this many times the RMSD apart
  cycles: how often to do that and fit again`,
    example: 'align 1mbn, 4hhb and chain A',
    params: [...pair, { name: 'cutoff' }, { name: 'cycles' }],
    async run({ engine, progress }, { mobile, target, cutoff, cycles }) {
      const options = {
        by: 'sequence' as const,
        ...(cutoff === undefined ? {} : { cutoff: parseNumber(cutoff, 'cutoff') }),
        ...(cycles === undefined ? {} : { cycles: parseNumber(cycles, 'cycles') }),
      };
      const view = await engine();
      progress('Aligning…');
      const result = await view.superpose(mobile, target, options);
      return describeComparison(result, view.comparison());
    },
  },
  super: {
    name: 'super',
    summary:
      'Move an object so that it fits on another one by the shape of the backbone. For proteins whose sequences differ. Heme uses TM-align for it.',
    example: 'super 1mbn, 4hhb and chain B',
    params: pair,
    async run({ engine, progress }, { mobile, target }) {
      const view = await engine();
      progress('Aligning…');
      const result = await view.superpose(mobile, target, { by: 'structure' });
      return describeComparison(result, view.comparison());
    },
  },
  morph: {
    name: 'morph',
    summary: `Make an object that moves from one shape of a molecule to another. What lies between the two is calculated, and wasn’t measured. PyMOL’s takes other things.
  start, end: the same molecule in two shapes
  states: how many to calculate, both ends included, from 3 to ${MOST_STEPS}`,
    example: 'morph breathing, 4hhb, 2dn1',
    params: [
      { name: 'name', required: true },
      { name: 'start', required: true, kind: 'selection' },
      { name: 'end', required: true, kind: 'selection' },
      { name: 'states' },
    ],
    async run({ engine, progress }, { name, start, end, states: text }) {
      const states = text === undefined ? USUAL_STEPS : parseNumber(text, 'states');
      if (!(Number.isInteger(states) && states >= 3 && states <= MOST_STEPS)) {
        throw new CommandError(`states goes from 3 to ${MOST_STEPS}.`);
      }
      const view = await engine();
      progress('Working out the way from one to the other…');
      const made = await view.morph(objectName(name), start, end, states);
      const glides = view.canGlide(made.name);
      if (glides && !wantsStillness()) {
        progress('Drawing the shapes in between…');
        await view.setMoving(made.name, true);
      }
      const { chains, leftOut, arriving, leaving, rmsd, farthest } = made;
      return [
        `Made ${made.name}, from ${made.from} to ${made.to}: ${count(chains, 'chain')}, whose backbone goes ${rmsd.toFixed(1)} Å (RMSD) and at most ${farthest.toFixed(1)} Å.`,
        leftOut > 0 ? `${count(leftOut, 'chain')} without a partner stayed out.` : '',
        arriving.length > 0
          ? `On the way, ${arriving.join(' and ')} appears where ${made.to} has it.`
          : '',
        leaving.length > 0
          ? `On the way, ${leaving.join(' and ')} fades, since ${made.to} has none.`
          : '',
        'The shapes in between are calculated. Nobody has measured them.',
        glides ? '' : 'Mol* shows them one by one. Heme’s own renderer moves smoothly.',
      ]
        .filter(Boolean)
        .join(' ');
    },
  },
  pair_fit: {
    name: 'pair_fit',
    summary: `Move an object so that the atoms you name fit on others: the first of mobile on the first of target, and so on.
  more: other pairs, such as mobile2, target2. All that move have to be of one object`,
    example:
      'pair_fit 1mbn and name CA and resi 80-93, 4hhb and chain A and name CA and resi 74-87',
    params: [...pair, { name: 'more', rest: true, kind: 'selection' }],
    async run({ engine }, { mobile, target, more }) {
      const others = more?.trim() ? split(more, ',').map((one) => one.trim()) : [];
      if (others.length % 2 > 0 || others.some((one) => !one)) {
        throw new CommandError('Each selection that moves needs one to fit onto.');
      }
      const all = [mobile, target, ...others];
      const pairs = Array.from(
        { length: all.length / 2 },
        (_, i) => [all[2 * i]!, all[2 * i + 1]!] as const,
      );
      return describeFit(await (await engine()).fitAtoms(pairs));
    },
  },
  intra_fit: {
    name: 'intra_fit',
    summary: `Lay all states of an object over one of them. For NMR ensembles and other files with several models.
  selection: the atoms to fit, such as a core that keeps its shape
  state: the one that stays where it is, 1 if left out`,
    example: 'intra_fit 1d3z and resi 1-70 and name CA, 1',
    params: [{ name: 'selection', required: true }, { name: 'state' }],
    async run({ engine, progress }, { selection: atoms, state }) {
      const reference = state === undefined ? 1 : parseNumber(state, 'state');
      const view = await engine();
      progress('Fitting the states…');
      return describeEnsemble(await view.fitStates(atoms, reference));
    },
  },
  rmsf: {
    name: 'rmsf',
    summary:
      'Tell how far residues stray from their mean place over the states of an object, as those lie now. Use intra_fit first if they aren’t laid over each other.',
    example: 'rmsf 1d3z',
    params: [selection],
    once: true,
    async run({ engine, progress }, args) {
      const view = await engine();
      progress('Reading the states…');
      const all = await view.fluctuations(args.selection ?? '');
      if (all.length === 0) {
        throw new CommandError('There is no protein or nucleic acid there.');
      }
      const mean = all.reduce((sum, { rmsf }) => sum + rmsf, 0) / all.length;
      const mobile = [...all].sort((a, b) => b.rmsf - a.rmsf).slice(0, MOST_MOBILE);
      return [
        `${count(all.length, 'residue')}: ${mean.toFixed(2)} Å on average. The most mobile:`,
        ...mobile.map((one) => `${describeResidue(one)}: ${one.rmsf.toFixed(2)} Å`),
      ].join('\n');
    },
  },
  rms: {
    name: 'rms',
    summary:
      'Tell how well two sets of atoms fit on each other, without moving them. Atoms are paired by chain, residue number and name.',
    example: 'rms 4hhb and chain A and name CA, 1hho and chain A and name CA',
    params: pair,
    once: true,
    run: ({ engine }, { mobile, target }) =>
      engine().then((view) => describeFit(view.compare(mobile, target, true))),
  },
  rms_cur: {
    name: 'rms_cur',
    summary: 'The same as rms, but for where the atoms are now.',
    example: 'rms_cur 4hhb and name CA, 1hho and name CA',
    params: pair,
    once: true,
    run: ({ engine }, { mobile, target }) =>
      engine().then((view) => describeFit(view.compare(mobile, target, false))),
  },
  dss: {
    name: 'dss',
    summary:
      'Work out helices and strands from the coordinates, in place of what the file says. Heme uses DSSP’s rules for it.',
    example: 'dss 4hhb',
    params: [{ name: 'object' }],
    async run({ engine, progress }, { object }) {
      const view = await engine();
      const objects = object ? objectsIn(view, object) : view.objects();
      if (objects.length === 0) throw new CommandError('Load a structure first.');
      const lines: string[] = [];
      for (const { name } of objects) {
        progress(`Assigning ${name}…`);
        const { helix, strand } = await view.assignSecondary(name);
        lines.push(`${name}: ${count(helix, 'residue')} in helices, ${strand} in strands`);
      }
      return lines.join('\n');
    },
  },
  h_add: {
    name: 'h_add',
    summary:
      'Add the hydrogens that atoms lack, at ideal angles. Most X-ray structures come without them.',
    example: 'h_add organic',
    params: [selection],
    async run({ engine, progress }, args) {
      const view = await engine();
      progress('Adding hydrogens…');
      return `Added ${count(await view.addHydrogens(args.selection ?? ''), 'hydrogen')}.`;
    },
  },
  symexp: {
    name: 'symexp',
    summary: `Show the neighbours in the crystal, each as an object.
  prefix: what their names start with
  cutoff: how close they have to come to the selection, in ångströms`,
    example: 'symexp near_, 1lyz, 1lyz, 5',
    params: [
      { name: 'prefix', required: true },
      { name: 'object', required: true, kind: 'object' },
      { name: 'selection', required: true },
      { name: 'cutoff', required: true },
    ],
    async run({ engine, progress }, args) {
      const cutoff = parseNumber(args.cutoff, 'cutoff');
      if (cutoff <= 0 || cutoff > 50) throw new CommandError('cutoff goes up to 50 Å.');
      const view = await engine();
      progress('Building the crystal…');
      const made = await view.addSymmetryMates(
        objectName(args.prefix),
        args.object,
        args.selection,
        cutoff,
      );
      return `Added ${made.join(', ')}.`;
    },
  },
  split_states: {
    name: 'split_states',
    summary: 'Make an object of each state, such as the models of an NMR ensemble.',
    example: 'split_states 1d3z, 1, 3',
    params: [
      { name: 'object', required: true },
      { name: 'first' },
      { name: 'last' },
      { name: 'prefix' },
    ],
    async run({ engine, progress }, args) {
      const view = await engine();
      const [object, ...more] = objectsIn(view, args.object);
      if (!object || more.length > 0) throw new CommandError('Split one object at a time.');
      const first = args.first === undefined ? 1 : parseNumber(args.first, 'first');
      const last = args.last === undefined ? object.states : parseNumber(args.last, 'last');
      if (first > last) throw new CommandError('first can’t come after last.');
      if (last - first >= MOST_STATES) {
        throw new CommandError(
          `Heme can split at most ${MOST_STATES} states at once. Use first and last.`,
        );
      }
      const prefix = args.prefix === undefined ? `${object.name}_` : objectName(args.prefix);
      for (let state = first; state <= last; state++) {
        const name = `${prefix}${String(state).padStart(4, '0')}`;
        progress(`Making ${name}…`);
        await view.create(name, `model ${object.name}`, { state });
      }
      await view.setEnabled(object.name, false);
      return `Made ${count(last - first + 1, 'object')}, and turned ${object.name} off.`;
    },
  },
  iterate: {
    name: 'iterate',
    summary:
      'List something about each atom. Takes what label takes, and several things with commas between them. It can’t change them.',
    example: 'iterate resn HEM and elem Fe, chain, resi, b',
    params: [
      { name: 'selection', required: true },
      { name: 'expression', required: true, rest: true, kind: LABEL_PROPERTIES },
    ],
    once: true,
    async run({ engine }, args) {
      const view = await engine();
      const parts = parseExpressions(args.expression);
      const lines = view.list(args.selection, parts, MOST_LINES);
      const more = view.count(args.selection) - lines.length;
      return [...lines, ...(more > 0 ? [`… and ${count(more, 'more atom')}`] : [])].join('\n');
    },
  },
  get_extent: {
    name: 'get_extent',
    summary: 'Tell the corners of the box around a selection, in ångströms.',
    example: 'get_extent chain A',
    params: [selection],
    once: true,
    async run({ engine }, args) {
      const { min, max } = (await engine()).extent(args.selection ?? '');
      const corner = (point: readonly number[]) => point.map((one) => one.toFixed(3)).join(', ');
      const size = max.map((one, i) => (one - min[i]!).toFixed(1)).join(' × ');
      return `[${corner(min)}] to [${corner(max)}]: ${size} Å`;
    },
  },
};
