import type { AtomInfo, ObjectSummary, ResidueRef, SelectionSummary } from '../engine';
import type { Command } from '../commands/types';
import { expressionFor } from '../selection/pick';
import { CLICKED } from './picking';

/** What the analysis panel can show. */
export const ANALYSES = {
  closeup: 'Ligand or interface',
  interactions: 'Interactions',
  density: 'Electron density',
  ramachandran: 'Ramachandran plot',
  b_factor: 'B-factor and pLDDT',
  area: 'Surface area',
  contacts: 'Contact map',
  disulfides: 'Disulfide bonds',
  composition: 'Composition',
  compare: 'Compare structures',
  ensemble: 'Ensemble of states',
} as const;
export type Analysis = keyof typeof ANALYSES;

export interface Scope {
  /** What selects it; empty for everything. */
  readonly selection: string;
  readonly label: string;
}

/** What there is to analyse: everything, each object that is turned on, its chains, and selections. */
export function scopesOf(
  objects: readonly ObjectSummary[],
  selections: readonly SelectionSummary[],
): Scope[] {
  const on = objects.filter(({ enabled }) => enabled);
  return [
    { selection: '', label: 'Everything' },
    ...on.flatMap(({ name, parts }) => [
      { selection: name, label: name },
      ...parts
        .filter((chain) => chain.parts.some(({ kind }) => kind === 'polymer'))
        .map((chain) => ({
          selection: `${name} and ${chain.selection}`,
          label: `${name}, chain ${chain.id}`,
        })),
    ]),
    ...selections
      .filter(({ atoms }) => atoms > 0)
      .map(({ name }) => ({ selection: name, label: `Selection ${name}` })),
  ];
}

/** What selects the ligands and ions of everything that is turned on, or empty without any. */
export const ligandsIn = (objects: readonly ObjectSummary[]): string =>
  objects
    .filter(({ enabled }) => enabled)
    .flatMap(({ name, parts }) =>
      parts
        .flatMap((chain) => chain.parts)
        .filter(({ kind }) => kind === 'ligand' || kind === 'ion')
        .map(({ selection }) => `(${name} and ${selection})`),
    )
    .join(' or ');

/** An object or one of its chains, to lay over another. */
export interface Fittable extends Scope {
  readonly object: string;
  /** Null for all of the object. */
  readonly chain: string | null;
}

/** What can be aligned: protein and nucleic acids that are turned on. */
export function fittableIn(objects: readonly ObjectSummary[]): Fittable[] {
  return objects.flatMap(({ name, enabled, parts }) => {
    const chains = parts.filter((chain) => chain.parts.some(({ kind }) => kind === 'polymer'));
    if (!enabled || chains.length === 0) return [];
    return [
      { selection: name, label: name, object: name, chain: null },
      // A single chain is the same as all of it.
      ...(chains.length < 2 ? [] : chains).map((chain) => ({
        selection: `${name} and ${chain.selection}`,
        label: `${name}, chain ${chain.id}`,
        object: name,
        chain: chain.id,
      })),
    ];
  });
}

/** What moves and what stays: what was chosen as far as it is still there, or a good guess. */
export function fittingOf(
  all: readonly Fittable[],
  chosen: { readonly mobile: string; readonly target: string },
): { mobile: Fittable; target: Fittable } | null {
  const find = (selection: string) => all.find((one) => one.selection === selection);
  // What was opened last goes on what was there before.
  const mobile = find(chosen.mobile) ?? all.findLast(({ chain }) => chain === null);
  if (!mobile) return null;
  const target =
    find(chosen.target) ??
    all.find(({ object }) => object !== mobile.object) ??
    all.find(({ selection, chain }) => chain !== null && selection !== mobile.selection);
  if (!target) return null;
  if (find(chosen.mobile) || mobile.object !== target.object) return { mobile, target };
  // Of a single object, one chain can go on another.
  const other = all.find(
    ({ selection, chain }) => chain !== null && selection !== target.selection,
  );
  return { mobile: other ?? mobile, target };
}

/** What selects a residue. */
export const selectionOf = (residue: ResidueRef): string =>
  expressionFor({ ...residue, atomName: '' }, 'residue');

/** Select residues as if they had been clicked. */
export function selectResidues(residues: readonly ResidueRef[]): Command {
  const each = [...new Set(residues.map(selectionOf))];
  const selection = each.length === 1 ? each[0]! : each.map((one) => `(${one})`).join(' or ');
  return { name: 'select', args: { name: CLICKED, selection } };
}

/** Whether what the pointer is on belongs to a residue. */
export const isAt = (residue: ResidueRef, atom: AtomInfo | null): boolean =>
  atom !== null &&
  atom.residueNumber === residue.residueNumber &&
  atom.chain === residue.chain &&
  atom.object === residue.object &&
  atom.residueName === residue.residueName &&
  atom.copy === residue.copy;
