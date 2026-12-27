import type { Command } from '../commands/types';
import type { FocusSummary, Granularity, MouseMode, Pick, SelectionSummary } from '../engine';
import { expressionFor } from '../selection/pick';

/** The selection that clicking makes, named as in PyMOL. */
export const CLICKED = 'sele';

/** What a click does: a command, the menu for what was clicked, or nothing. */
export function actionFor(
  pick: Pick,
  view: { readonly granularity: Granularity; readonly mouseMode: MouseMode },
  selections: readonly SelectionSummary[],
  focused: FocusSummary | null = null,
): Command | 'menu' | null {
  const { atom, button, double } = pick;
  const active = selections.find((selection) => selection.active);
  if (!atom) {
    return button === 'left' && !pick.extend && active ? { name: 'deselect', args: {} } : null;
  }
  if (button === 'right') return 'menu';
  const expression = expressionFor(atom, view.granularity);
  if (double || button === 'middle') return { name: 'center', args: { selection: expression } };

  // The first click on a ligand looks at it, and the next one selects it.
  if (atom.kind === 'ligand' && !pick.extend && view.mouseMode === 'simple') {
    const ligand = expressionFor(atom, 'residue');
    const { granularity } = view;
    if (granularity === 'residue' && !focused?.selections.includes(ligand)) {
      return { name: 'focus', args: { selection: ligand } };
    }
  }
  return selecting(expression, pick, view, selections);
}

/** Select `expression`, or add it to what was clicked before or take it away again. */
export function selecting(
  expression: string,
  { extend, selected }: { readonly extend: boolean; readonly selected: boolean },
  { mouseMode }: { readonly mouseMode: MouseMode },
  selections: readonly SelectionSummary[],
): Command {
  const select = (selection: string): Command => ({
    name: 'select',
    args: { name: CLICKED, selection },
  });
  const active = selections.find((selection) => selection.active);
  // PyMOL's own mouse always adds and takes away.
  const adjust = extend || mouseMode === 'pymol';
  if (!adjust || active?.name !== CLICKED) return select(expression);
  return select(selected ? `${CLICKED} and not (${expression})` : `${CLICKED} or (${expression})`);
}
