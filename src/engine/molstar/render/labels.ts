import { TextBuilder } from 'molstar/lib/mol-geo/geometry/text/text-builder';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import {
  ComplexRepresentation,
  type StructureRepresentationProvider,
} from 'molstar/lib/mol-repr/structure/representation';
import {
  ComplexTextParams,
  ComplexTextVisual,
} from 'molstar/lib/mol-repr/structure/complex-visual';
import {
  eachSerialElement,
  ElementIterator,
  getSerialElementLoci,
} from 'molstar/lib/mol-repr/structure/visual/util/element';
import type { Structure } from 'molstar/lib/mol-model/structure';
import { MarkerAction } from 'molstar/lib/mol-util/marker-action';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import { labelOf, placeOf } from '../structure/labels';

const Params = {
  ...ComplexTextParams,
  /** Goes up whenever the texts change, which tells Mol* to read them again. */
  version: PD.Numeric(0),
  scale: PD.Numeric(1),
};

/** The height of the letters, in ångströms. */
export const SIZE = { atom: 0.7, residue: 1.3, chain: 5 } as const;
/** How far they float in front of their atom, out of the sticks and ribbons around it. */
export const LIFT = { atom: 1.5, residue: 5, chain: 15 } as const;

const TextVisual = (materialId: number) =>
  ComplexTextVisual<typeof Params>(
    {
      defaultProps: PD.getDefaultValues(Params),
      createGeometry(_ctx, structure, _theme, props, before) {
        const builder = TextBuilder.create(props, 256, 256, before);
        const at = Vec3();
        const { cumulativeUnitElementCount: start } = structure.serialMapping;
        structure.units.forEach((unit, u) => {
          for (let i = 0; i < unit.elements.length; i++) {
            const element = unit.elements[i]!;
            const label = labelOf(unit.model, element);
            if (!label) continue;
            placeOf(at, unit, element, label);
            const { text, level } = label;
            builder.add(
              text,
              at[0]!,
              at[1]!,
              at[2]!,
              LIFT[level],
              SIZE[level] * props.scale,
              start[u]! + i,
            );
          }
        });
        return builder.getText();
      },
      createLocationIterator: ElementIterator.fromStructure,
      getLoci: getSerialElementLoci,
      eachLocation: eachSerialElement,
      setUpdateState(state, next, now) {
        state.createGeometry = next.version !== now.version || next.scale !== now.scale;
      },
    },
    materialId,
  );

/** Text next to atoms. Mol*'s own can only show names that it picks itself. */
export const LABELS = {
  name: 'heme-labels',
  label: 'Labels',
  description: '',
  getParams: () => Params,
  factory: (ctx: never, getParams: never) => {
    const representation = ComplexRepresentation('Labels', ctx, getParams, TextVisual as never);
    // The pointer means what is behind them.
    representation.setState({ pickable: false, markerActions: MarkerAction.None });
    return representation;
  },
  defaultValues: PD.getDefaultValues(Params),
  defaultColorTheme: { name: 'uniform' },
  defaultSizeTheme: { name: 'uniform' },
  isApplicable: (structure: Structure) => structure.elementCount > 0,
} as unknown as StructureRepresentationProvider<PD.Params>;
