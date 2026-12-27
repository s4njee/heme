import { MeshBuilder } from 'molstar/lib/mol-geo/geometry/mesh/mesh-builder';
import { addCylinder } from 'molstar/lib/mol-geo/geometry/mesh/builder/cylinder';
import { addSphere } from 'molstar/lib/mol-geo/geometry/mesh/builder/sphere';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh';
import { Text } from 'molstar/lib/mol-geo/geometry/text/text';
import { TextBuilder } from 'molstar/lib/mol-geo/geometry/text/text-builder';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Shape } from 'molstar/lib/mol-model/shape';
import {
  PluginStateObject as SO,
  PluginStateTransform,
} from 'molstar/lib/mol-plugin-state/objects';
import { Representation } from 'molstar/lib/mol-repr/representation';
import { ShapeRepresentation } from 'molstar/lib/mol-repr/shape/representation';
import { Task } from 'molstar/lib/mol-task';
import { Color } from 'molstar/lib/mol-util/color';
import { MarkerAction } from 'molstar/lib/mol-util/marker-action';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import type { Drawing } from '../structure/measurements';

/** The height of the letters, in ångströms. */
export const LETTERS = 1;
/** How far they float in front of the dashes, out of the sticks around them. */
export const LIFT = 3;
/** Of dots, in ångströms: a little more than a ball of balls and sticks. */
const DOT = 0.45;

const Params = {
  ...Mesh.Params,
  ...Text.Params,
  color: PD.Color(Color(0)),
  textColor: PD.Color(Color(0)),
  textScale: PD.Numeric(1),
  dashLength: PD.Numeric(0.15),
  dashRadius: PD.Numeric(0.07),
};
type Props = PD.Values<typeof Params>;

function dashes(_ctx: unknown, drawing: Drawing, props: Props, before?: Shape<Mesh>) {
  const state = MeshBuilder.createState(1024, 512, before?.geometry);
  const { dashLength: length, dashRadius: radius } = props;
  const style = { radiusTop: radius, radiusBottom: radius, radialSegments: 8, topCap: true };
  const [from, to] = [Vec3(), Vec3()];
  drawing.paths.forEach((path, group) => {
    state.currentGroup = group;
    // Dashes go around corners as if the path were straight.
    let done = 0;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!];
      const whole = Vec3.distance(a, b);
      if (whole < 1e-6) continue;
      for (let dash = Math.floor(done / (2 * length)); ; dash++) {
        const start = Math.max(0, dash * 2 * length - done);
        const end = Math.min(whole, (dash * 2 + 1) * length - done);
        if (start >= whole) break;
        if (end <= start) continue;
        Vec3.lerp(from, a, b, start / whole);
        Vec3.lerp(to, a, b, end / whole);
        addCylinder(state, from, to, 1, { ...style, bottomCap: true });
      }
      done += whole;
    }
  });
  drawing.dots.forEach((dot, i) => {
    state.currentGroup = drawing.paths.length + i;
    addSphere(state, dot, DOT, 2);
  });
  const color = () => props.color;
  return Shape.create(
    'Dashes',
    drawing,
    MeshBuilder.getMesh(state),
    color,
    () => 1,
    () => '',
  );
}

function texts(_ctx: unknown, drawing: Drawing, props: Props, before?: Shape<Text>) {
  const builder = TextBuilder.create(props, 64, 32, before?.geometry);
  drawing.labels.forEach(({ text, at }, group) => {
    builder.add(text, at[0]!, at[1]!, at[2]!, LIFT, 1, group);
  });
  const color = () => props.textColor;
  return Shape.create(
    'Values',
    drawing,
    builder.getText(),
    color,
    () => LETTERS * props.textScale,
    () => '',
  );
}

// The pointer means the atoms behind them.
const modifyState = (state: Partial<Representation.State>) => ({
  ...state,
  pickable: false,
  markerActions: MarkerAction.None,
});

const VISUALS = {
  dashes: () => ShapeRepresentation(dashes as never, Mesh.Utils, { modifyState }),
  texts: () => ShapeRepresentation(texts as never, Text.Utils, { modifyState }),
};

/** Dashed lines with a text next to them, at places that were worked out already. */
export const MeasurementShape = PluginStateTransform.BuiltIn({
  name: 'heme-measurement',
  display: { name: 'Measurement' },
  from: SO.Root,
  to: SO.Shape.Representation3D,
  params: {
    drawing: PD.Value<Drawing>({ paths: [], dots: [], labels: [] }, { isHidden: true }),
    props: PD.Value<object>({}, { isHidden: true }),
  },
})({
  apply: (
    { params },
    plugin: { canvas3d?: { webgl: unknown }; representation: { structure: { themes: object } } },
  ) =>
    Task.create('Draw measurement', async (ctx) => {
      const context = {
        webgl: plugin.canvas3d?.webgl,
        ...plugin.representation.structure.themes,
      };
      const getParams = () => ({
        ...Params,
        visuals: PD.MultiSelect(['dashes', 'texts'], PD.objectToOptions(VISUALS)),
      });
      const repr = Representation.createMulti(
        'Measurement',
        context as never,
        getParams as never,
        Representation.StateBuilder,
        VISUALS as never,
      );
      const props = {
        ...PD.getDefaultValues(getParams()),
        fontQuality: 4,
        ...params.props,
      };
      await repr.createOrUpdate(props as never, params.drawing as never).runInContext(ctx);
      return new SO.Shape.Representation3D(
        { repr: repr as never, sourceData: params.drawing },
        { label: 'Measurement' },
      );
    }),
});
