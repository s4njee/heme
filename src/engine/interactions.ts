import type { InteractionKind, InteractionSummary, Legend } from './types';

export const INTERACTION_NAMES: Readonly<Record<InteractionKind, string>> = {
  hbond: 'Hydrogen bonds',
  salt_bridge: 'Salt bridges',
  pi_stacking: 'π-stacking',
  cation_pi: 'Cation–π',
  hydrophobic: 'Hydrophobic contacts',
  metal: 'Metal coordination',
  halogen: 'Halogen bonds',
  helix_bond: 'α-helix, i→i+4',
  turn_bond: 'Turn or 3₁₀ helix, i→i+3',
  pi_bond: 'π-helix, i→i+5',
  ladder_bond: 'Sheets and other bonds',
};

/** What the colours of the dashed lines mean, or null if none are drawn. */
export function interactionLegend(sets: readonly InteractionSummary[]): Legend | null {
  const keys = new Map(
    sets
      .filter(({ enabled }) => enabled)
      .flatMap(({ kinds }) => kinds)
      .filter(({ count, shown }) => count > 0 && shown)
      .map(({ kind, color }) => [kind, { label: INTERACTION_NAMES[kind], color }]),
  );
  const order = Object.keys(INTERACTION_NAMES) as InteractionKind[];
  const listed = order.flatMap((kind) => keys.get(kind) ?? []);
  return listed.length > 0 ? { kind: 'keys', title: 'Interactions', keys: listed } : null;
}
