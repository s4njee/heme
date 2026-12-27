import type { Command } from '../commands/types';
import type { AtomInfo, LabelPart, MeasurementKind } from '../engine';
import { expressionFor } from '../selection/pick';

/** What a click stands for: the atom, the ring it is in, or the middle of its residue. */
export const MEASURE_FROM = ['atoms', 'rings', 'residues'] as const;
export type MeasureFrom = (typeof MEASURE_FROM)[number];

export interface Clicked {
  readonly expression: string;
  /** Such as “HIS 87 NE2”. */
  readonly label: string;
}

/** Measuring by clicking: what, and what was clicked so far. */
export interface Measuring {
  readonly kind: MeasurementKind;
  readonly from: MeasureFrom;
  readonly clicked: readonly Clicked[];
  /** Why the last click didn't count, or empty. */
  readonly problem: string;
}

export const START: Measuring = { kind: 'distance', from: 'atoms', clicked: [], problem: '' };

const NEEDED: Readonly<Record<MeasurementKind, number>> = { distance: 2, angle: 3, dihedral: 4 };
const ORDER = ['first', 'second', 'third', 'fourth'] as const;
const THINGS: Readonly<Record<MeasureFrom, string>> = {
  atoms: 'atom',
  rings: 'ring',
  residues: 'residue',
};

/** What the engine knows about atoms. */
export interface Lookup {
  count(selection: string): number;
  list(selection: string, parts: readonly LabelPart[], most: number): readonly string[];
}

/** The place that a click on `atom` means, or why it doesn't mean one. */
export function placeFor(
  atom: AtomInfo,
  from: MeasureFrom,
  lookup: Lookup,
): Clicked | { readonly problem: string } {
  const residue = `${atom.residueName} ${atom.residueNumber}`.trim();
  if (from === 'residues') return { expression: expressionFor(atom, 'residue'), label: residue };
  const exact = expressionFor(atom, 'atom');
  if (from === 'rings') {
    const expression = `byring (${exact})`;
    if (lookup.count(expression) > 0) return { expression, label: `the ring of ${residue}` };
    return { problem: `${`${residue} ${atom.atomName}`.trim()} isn’t in a ring.` };
  }
  if (atom.atomName) return { expression: exact, label: `${residue} ${atom.atomName}` };
  // A cartoon stands for whole residues. It passes through one atom of each.
  const names = lookup.list(exact, [{ property: 'name' }], 1000);
  const atomName = ['CA', "C4'"].find((name) => names.includes(name)) ?? names[0];
  if (!atomName) return { problem: `${residue} has no atoms to measure from.` };
  return {
    expression: expressionFor({ ...atom, atomName }, 'atom'),
    label: `${residue} ${atomName}`,
  };
}

/** Count a click, and take the measurement once there are enough of them. */
export function click(
  now: Measuring,
  place: ReturnType<typeof placeFor>,
): { readonly next: Measuring; readonly command: Command | null } {
  if ('problem' in place) return { next: { ...now, problem: place.problem }, command: null };
  const without = now.clicked.filter(({ expression }) => expression !== place.expression);
  // Clicking something again takes it back.
  const again = without.length < now.clicked.length;
  const clicked = again ? without : [...now.clicked, place];
  if (clicked.length < NEEDED[now.kind]) {
    return { next: { ...now, clicked, problem: '' }, command: null };
  }
  return { next: { ...now, clicked: [], problem: '' }, command: measure(now, clicked) };
}

function measure({ kind, from }: Measuring, clicked: readonly Clicked[]): Command {
  const [a, b, c, d] = clicked.map(({ expression }) => expression) as [
    string,
    string,
    string,
    string,
  ];
  const mode = { atoms: {}, rings: { mode: '4' }, residues: { mode: 'mass' } }[from];
  // Without a name, it gets one with a number, such as dist01.
  switch (kind) {
    case 'distance':
      return { name: 'distance', args: { name: a, selection1: b, ...mode } };
    case 'angle':
      return { name: 'angle', args: { name: a, selection1: b, selection2: c, ...mode } };
    case 'dihedral':
      return {
        name: 'dihedral',
        args: { name: a, selection1: b, selection2: c, selection3: d, ...mode },
      };
  }
}

/** What to do next, in words. */
export function hintFor({ kind, from, clicked, problem }: Measuring): string {
  const next = `Click the ${ORDER[clicked.length]} ${THINGS[from]}`;
  if (problem) return `${problem} ${next}.`;
  if (clicked.length === 0) {
    const where = kind === 'angle' ? '. The angle is at the second' : '';
    return `${next} of ${NEEDED[kind]}${where}.`;
  }
  return `${clicked.map(({ label }) => label).join(', ')}. ${next}.`;
}
