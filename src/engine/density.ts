import type { DensitySummary, Legend } from './types';

/** The names that crystallographers use. */
export const MAP_NAMES = { '2fo-fc': '2Fo–Fc', 'fo-fc': 'Fo–Fc', em: 'Cryo-EM map' } as const;

/** `1.5σ`, or a plain number for cryo-EM, whose maps have units of their own. */
export function levelText({ map, level }: Pick<DensitySummary, 'map' | 'level'>): string {
  return map === 'em' ? String(Number(level.toPrecision(3))) : `${level.toFixed(1)}σ`;
}

/** What the colours of the density maps mean, or null if none are drawn. */
export function densityLegend(densities: readonly DensitySummary[]): Legend | null {
  const keys = new Map(
    densities
      .filter(({ enabled }) => enabled)
      .flatMap((one) => {
        const [color, below] = one.colors as [number, number?];
        const level = levelText(one);
        if (one.map !== 'fo-fc') return [{ label: `${MAP_NAMES[one.map]} at ${level}`, color }];
        return [
          { label: `Missing from the model, +${level}`, color },
          { label: `Not in the data, −${level}`, color: below! },
        ];
      })
      .map((key) => [`${key.label} ${key.color}`, key]),
  );
  return keys.size > 0 ? { kind: 'keys', title: 'Density', keys: [...keys.values()] } : null;
}
