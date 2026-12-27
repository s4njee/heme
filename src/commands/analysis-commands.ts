import { compositionOf } from '../analysis/composition';
import { describeResidue } from '../analysis/names';
import { regionOf } from '../analysis/ramachandran';
import { countRows, tableOf, TABLES } from '../analysis/tables';
import {
  CONTACT_KINDS,
  type ContactKind,
  type FocusSummary,
  INTERACTION_KINDS,
  type InteractionKind,
  type InteractionSummary,
} from '../engine';
import { INTERACTION_NAMES } from '../engine/interactions';
import { objectName } from '../selection/names';
import { closest } from '../util/closest';
import { BYTE_ORDER_MARK, toCsvText } from '../util/csv';
import { count } from '../util/text';
import { numbered, takenNames } from './names';
import { CommandError, type CommandName, type Registry } from './types';
import { parseChoice } from './values';

type AnalysisCommand = Extract<
  CommandName,
  | 'interactions'
  | 'backbone_bonds'
  | 'show_interactions'
  | 'hide_interactions'
  | 'focus'
  | 'interface'
  | 'unfocus'
  | 'get_area'
  | 'disulfides'
  | 'ramachandran'
  | 'composition'
  | 'save_table'
>;

/** Longer lists push everything else out of the log. */
const MOST_LINES = 100;

function parseKinds<K extends InteractionKind>(
  text: string | undefined,
  all: readonly K[],
): readonly K[] {
  const words = text?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  if (words.length === 0 || words.includes('all')) return all;
  return words.map((word) => {
    const found = all.find((kind) => kind === word);
    if (found) return found;
    const near = closest(word, all);
    throw new CommandError(
      `“${word}” isn’t a type of interaction.${near ? ` Did you mean “${near}”?` : ''} There are ${all.join(', ')}.`,
    );
  });
}

function describeSet({ name, kinds }: InteractionSummary): string {
  const parts = kinds
    .filter(({ count: found }) => found > 0)
    .map(({ kind, count: found }) => `${INTERACTION_NAMES[kind].toLowerCase()} ${found}`);
  return `${name}: ${parts.join(', ')}`;
}

function describeFocus({ kind, titles, residues, interactions, buried }: FocusSummary): string {
  const found = count(interactions.length, 'interaction');
  if (kind === 'ligand') {
    return `${titles[0]}: ${count(residues.length, 'residue')} around it, ${found}.`;
  }
  const sides = titles.map(
    (title, side) =>
      `${count(residues.filter((one) => one.side === side).length, 'residue')} of ${title.replace(/^Chain/, 'chain')}`,
  );
  return `${sides.join(' and ')}, with ${found}. ${describeBuried(buried!)}`;
}

/** Both sides lose about the same, and half of it is what most papers call the interface area. */
const describeBuried = (buried: number) =>
  `They hide ${area(buried)} from water, so the interface is ${area(buried / 2)}.`;

const area = (value: number) => `${Math.round(value).toLocaleString('en-US')} Å²`;

const listed = (lines: readonly string[]) =>
  lines.length <= MOST_LINES
    ? lines
    : [...lines.slice(0, MOST_LINES), `… and ${lines.length - MOST_LINES} more`];

const types = { name: 'types' } as const;
const set = { name: 'name', kind: 'interactions' } as const;
const once = true;

export const ANALYSIS_COMMANDS: Pick<Registry, AnalysisCommand> = {
  interactions: {
    name: 'interactions',
    summary: `Find what holds two selections together, and draw dashed lines in a colour for each type.
  selection2: all of the object if left out
  types: some of ${CONTACT_KINDS.join(', ')}, with spaces between
  name: what to call them`,
    example: 'interactions resn HEM and chain A, polymer, metal hbond',
    params: [
      { name: 'selection1', required: true },
      { name: 'selection2' },
      { ...types, kind: CONTACT_KINDS },
      { name: 'name', kind: [] },
    ],
    async run({ engine, progress }, { selection1, selection2, types: wanted, name }) {
      const kinds = parseKinds<ContactKind>(wanted, CONTACT_KINDS);
      const view = await engine();
      progress('Looking for interactions…');
      const called = name ? objectName(name) : numbered('contacts', takenNames(view));
      return describeSet(
        await view.findInteractions(called, selection1, selection2?.trim() || null, kinds),
      );
    },
  },
  backbone_bonds: {
    name: 'backbone_bonds',
    summary:
      'Find the hydrogen bonds between backbones by DSSP’s rule, and draw them. Helices have them from each residue to the fourth after it, and sheets like the rungs of ladders.',
    example: 'backbone_bonds chain A',
    params: [{ name: 'selection' }, { name: 'name', kind: [] }],
    async run({ engine, progress }, { selection, name }) {
      const view = await engine();
      progress('Looking for hydrogen bonds…');
      const called = name ? objectName(name) : numbered('backbone', takenNames(view));
      return describeSet(await view.findBackboneBonds(called, selection ?? ''));
    },
  },
  show_interactions: {
    name: 'show_interactions',
    summary: `Draw some types of interactions that were found.
  types: some of ${INTERACTION_KINDS.join(', ')}, with spaces between, or all
  name: which interactions, or all`,
    example: 'show_interactions hydrophobic',
    params: [{ ...types, kind: INTERACTION_KINDS }, set],
    async run({ engine }, { types: wanted, name }) {
      await (
        await engine()
      ).showInteractions(parseKinds(wanted, INTERACTION_KINDS), true, named(name));
    },
  },
  hide_interactions: {
    name: 'hide_interactions',
    summary: 'Leave some types of interactions out. Takes the same as show_interactions.',
    example: 'hide_interactions hydrophobic, focus',
    params: [{ ...types, kind: INTERACTION_KINDS }, set],
    async run({ engine }, { types: wanted, name }) {
      await (
        await engine()
      ).showInteractions(parseKinds(wanted, INTERACTION_KINDS), false, named(name));
    },
  },
  focus: {
    name: 'focus',
    summary:
      'Look at a ligand up close: with the residues around it in sticks, its interactions, and the rest dimmed. Works for a single residue of a protein too.',
    example: 'focus resn HEM and chain A',
    params: [{ name: 'selection', required: true }],
    async run({ engine, progress }, { selection }) {
      const view = await engine();
      progress('Looking around…');
      return describeFocus((await view.focus({ kind: 'ligand', selection }))!);
    },
  },
  interface: {
    name: 'interface',
    summary:
      'Look at where two parts touch: the residues on both sides, the interactions between them, and how much surface they hide from water.',
    example: 'interface chain A, chain B',
    params: [
      { name: 'selection1', required: true },
      { name: 'selection2', required: true },
    ],
    async run({ engine, progress }, { selection1, selection2 }) {
      const view = await engine();
      progress('Measuring the interface…');
      const target = { kind: 'interface', selections: [selection1, selection2] } as const;
      return describeFocus((await view.focus(target))!);
    },
  },
  unfocus: {
    name: 'unfocus',
    summary: 'Stop looking at a ligand or an interface, and show the rest again.',
    example: 'unfocus',
    params: [],
    async run({ engine }) {
      await (await engine()).focus(null);
    },
  },
  get_area: {
    name: 'get_area',
    summary:
      'Tell how much of a selection water can reach, with everything around it but other waters. Heme rolls a ball of 1.4 Å over it, as Shrake and Rupley did.',
    example: 'get_area chain A',
    params: [{ name: 'selection' }],
    once,
    async run({ engine, progress }, { selection }) {
      const view = await engine();
      progress('Measuring the surface…');
      const residues = await view.areas(selection ?? '');
      const total = residues.reduce((sum, one) => sum + one.area, 0);
      const known = residues.filter(({ relative }) => relative !== null);
      const buried = known.filter(({ relative }) => relative! < 0.2).length;
      const inside =
        known.length > 1 ? `. ${buried} of ${known.length} amino acids are mostly buried` : '';
      return `${area(total)} over ${count(residues.length, 'residue')}${inside}.`;
    },
  },
  disulfides: {
    name: 'disulfides',
    summary: 'List the bonds between the sulfurs of cysteines.',
    example: 'disulfides 1lyz',
    params: [{ name: 'selection' }],
    once,
    async run({ engine }, { selection }) {
      const found = (await engine()).disulfides(selection ?? '');
      if (found.length === 0) return 'There are no disulfide bonds there.';
      return listed(
        found.map(
          ({ from, to, distance }) =>
            `${describeResidue(from)} – ${describeResidue(to)}: ${distance.toFixed(2)} Å`,
        ),
      ).join('\n');
    },
  },
  ramachandran: {
    name: 'ramachandran',
    summary:
      'Tell how many residues have φ and ψ angles at which none of their atoms clash, and list those that don’t.',
    example: 'ramachandran polymer',
    params: [{ name: 'selection' }],
    once,
    async run({ engine }, { selection }) {
      const all = (await engine()).torsions(selection ?? '');
      if (all.length === 0) {
        throw new CommandError('φ and ψ need a residue of a protein between two others.');
      }
      const regions = all.map((one) => regionOf(one.class, one.phi, one.psi));
      const number = (wanted: string) => regions.filter((region) => region === wanted).length;
      const outliers = all.filter((_, i) => regions[i] === 'outlier');
      return [
        `${count(all.length, 'residue')}: ${number('allowed')} allowed, ${number('borderline')} borderline, ${count(outliers.length, 'outlier')}`,
        ...listed(
          outliers.map(
            (one) => `${describeResidue(one)}: φ ${one.phi.toFixed(0)}°, ψ ${one.psi.toFixed(0)}°`,
          ),
        ),
      ].join('\n');
    },
  },
  composition: {
    name: 'composition',
    summary:
      'Count the residues of a protein or nucleic acid, and work out its weight, its charge at pH 7 and its isoelectric point from them.',
    example: 'composition chain A',
    params: [{ name: 'selection' }],
    once,
    async run({ engine }, { selection }) {
      const found = compositionOf((await engine()).residues(selection ?? ''));
      if (!found) throw new CommandError('There is no protein or nucleic acid there.');
      const { residues, chains, weight, charge, isoelectric, unknown, counts } = found;
      return [
        `${count(residues, 'residue')} in ${count(chains, 'chain')}, ${(weight / 1000).toFixed(1)} kDa`,
        `Charge at pH 7: ${signed(charge)}${isoelectric === null ? '' : `, pI ${isoelectric.toFixed(1)}`}`,
        ...(unknown > 0 ? [`${count(unknown, 'residue')} of unknown weight left out`] : []),
        counts.map(({ code, name, count: n }) => `${code === 'X' ? name : code} ${n}`).join(', '),
      ].join('\n');
    },
  },
  save_table: {
    name: 'save_table',
    summary: `Save what an analysis found, as a .csv file for a spreadsheet.
  table: ${TABLES.join(', ')}
  selection: of what. For interactions, their name`,
    example: 'save_table torsions, angles.csv, chain A',
    params: [
      { name: 'table', required: true, kind: TABLES },
      { name: 'filename', required: true },
      { name: 'selection' },
    ],
    once,
    async run({ engine, download, progress }, { table, filename, selection }) {
      const wanted = parseChoice(table, TABLES, 'table');
      const view = await engine();
      progress('Making the table…');
      const rows = await tableOf(wanted, view, selection ?? '');
      if (rows.length < 2) throw new CommandError('There is nothing to put in that table.');
      const name = `${filename
        .trim()
        .split(/[\\/]/)
        .at(-1)!
        .replace(/\.csv$/i, '')}.csv`;
      download(name, BYTE_ORDER_MARK + toCsvText(rows));
      return `Saved ${name}, with ${countRows(rows)}.`;
    },
  },
};

const named = (name: string | undefined) => {
  const wanted = name?.trim();
  return !wanted || wanted.toLowerCase() === 'all' ? undefined : wanted;
};

/** With a real minus sign, and a plus where there is one. */
export function signed(value: number): string {
  const text = Math.abs(value).toFixed(1);
  return text === '0.0' ? text : `${value < 0 ? '−' : '+'}${text}`;
}
