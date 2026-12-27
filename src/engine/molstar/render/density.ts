import { Lines } from 'molstar/lib/mol-geo/geometry/lines/lines';
import { LinesBuilder } from 'molstar/lib/mol-geo/geometry/lines/lines-builder';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh';
import { Mat4 } from 'molstar/lib/mol-math/linear-algebra';
import { Shape } from 'molstar/lib/mol-model/shape';
import {
  PluginStateObject as SO,
  PluginStateTransform,
} from 'molstar/lib/mol-plugin-state/objects';
import type { Representation } from 'molstar/lib/mol-repr/representation';
import { ShapeRepresentation } from 'molstar/lib/mol-repr/shape/representation';
import { Task } from 'molstar/lib/mol-task';
import { Color } from 'molstar/lib/mol-util/color';
import { MarkerAction } from 'molstar/lib/mol-util/marker-action';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import type { Contour } from '../structure/density';

/** Of the lines, in pixels. */
const WIDTH = 1.2;
/** The model has to show through a surface. */
const OPACITY = 0.45;

// The pointer means the atoms inside.
const modifyState = (state: Partial<Representation.State>) => ({
  ...state,
  pickable: false,
  markerActions: MarkerAction.None,
});

/** The contour of a density map, moved to where its structure is. */
export const DensityShape = PluginStateTransform.BuiltIn({
  name: 'heme-density',
  display: { name: 'Density' },
  from: SO.Root,
  to: SO.Shape.Representation3D,
  params: {
    contour: PD.Value<Contour>({ lines: new Float32Array() }, { isHidden: true }),
    place: PD.Value<Mat4 | null>(null, { isHidden: true }),
    color: PD.Color(Color(0)),
  },
})({
  apply: ({ params }) =>
    Task.create('Draw density', async (ctx) => {
      const { contour, color } = params;
      const place = params.place ?? Mat4.identity();
      const shapeOf = <G extends Lines | Mesh>(geometry: G) =>
        Shape.create(
          'Density',
          contour,
          geometry,
          () => color,
          () => 1,
          () => 'Density',
        );
      if ('lines' in contour) {
        const lines = linesOf(contour.lines);
        Lines.transform(lines, place);
        const repr = ShapeRepresentation(() => shapeOf(lines), Lines.Utils, { modifyState });
        const props = { ...PD.getDefaultValues(Lines.Params), sizeFactor: WIDTH };
        await repr.createOrUpdate(props, contour).runInContext(ctx);
        return drawn(repr, contour);
      }
      const { positions, normals, indices } = contour;
      const [vertices, triangles] = [positions.length / 3, indices.length / 3];
      const mesh = Mesh.create(
        positions.slice(),
        indices,
        normals.slice(),
        new Float32Array(vertices),
        vertices,
        triangles,
      );
      Mesh.transform(mesh, place);
      const repr = ShapeRepresentation(() => shapeOf(mesh), Mesh.Utils, { modifyState });
      const props = { ...PD.getDefaultValues(Mesh.Params), alpha: OPACITY, doubleSided: true };
      await repr.createOrUpdate(props, contour).runInContext(ctx);
      return drawn(repr, contour);
    }),
});

const drawn = (repr: unknown, sourceData: Contour) =>
  new SO.Shape.Representation3D({ repr: repr as never, sourceData }, { label: 'Density' });

function linesOf(segments: Float32Array): Lines {
  const count = segments.length / 6;
  const builder = LinesBuilder.create(Math.max(count, 1), Math.max(256, Math.ceil(count / 10)));
  for (let i = 0; i < segments.length; i += 6) {
    builder.add(
      segments[i]!,
      segments[i + 1]!,
      segments[i + 2]!,
      segments[i + 3]!,
      segments[i + 4]!,
      segments[i + 5]!,
      0,
    );
  }
  return builder.getLines();
}
