import { type Model, StructureElement, Unit } from 'molstar/lib/mol-model/structure';
import type { SizeTheme } from 'molstar/lib/mol-theme/size';
import type { ThemeDataContext } from 'molstar/lib/mol-theme/theme';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import { isPredicted } from '../structure/residues';

/** Radii in ångströms: of the best-known residues, of most, and of the least certain. */
const THIN = 0.2;
const USUAL = 0.4;
const THICK = 1.6;

type None = Record<never, PD.Any>;

/**
 * Thicker where the B-factor is higher. Only the spread within a structure means anything, so the
 * middle one gets the usual radius. In predicted models the column holds the confidence instead,
 * which is thick where it is low.
 */
function PuttyTheme(ctx: ThemeDataContext, props: PD.Values<None>): SizeTheme<None> {
  const models = ctx.structure?.models ?? [];
  const scales = new Map(models.map((model) => [model, radiusByFactor(model)]));
  return {
    factory: PuttyTheme,
    granularity: 'group',
    size(location) {
      if (!StructureElement.Location.is(location) || !Unit.isAtomic(location.unit)) return USUAL;
      const { model } = location.unit;
      const factor = model.atomicConformation.B_iso_or_equiv.value(location.element);
      return scales.get(model)?.(factor) ?? USUAL;
    },
    props,
  };
}

export function radiusByFactor(model: Model): (factor: number) => number {
  const { traceElementIndex } = model.atomicHierarchy.derived.residue;
  const { B_iso_or_equiv: column } = model.atomicConformation;
  const sign = isPredicted(model) ? -1 : 1;
  const factors: number[] = [];
  for (let residue = 0; residue < traceElementIndex.length; residue++) {
    const atom = traceElementIndex[residue]!;
    if (atom >= 0) factors.push(sign * column.value(atom));
  }
  factors.sort((a, b) => a - b);
  const at = (fraction: number) => factors[Math.floor(fraction * (factors.length - 1))] ?? 0;
  const [low, middle, high] = [at(0.02), at(0.5), at(0.98)];
  return (factor) => {
    const value = sign * factor;
    if (value <= middle) {
      const down = middle - low;
      return down > 0 ? USUAL - (USUAL - THIN) * Math.min(1, (middle - value) / down) : USUAL;
    }
    const up = high - middle;
    return up > 0 ? USUAL + (THICK - USUAL) * Math.min(1, (value - middle) / up) : USUAL;
  };
}

export const PuttyThemeProvider: SizeTheme.Provider<None, 'heme-putty'> = {
  name: 'heme-putty',
  label: 'B-factor',
  category: '',
  factory: PuttyTheme,
  getParams: () => ({}),
  defaultValues: {},
  isApplicable: (ctx) => !!ctx.structure,
};
