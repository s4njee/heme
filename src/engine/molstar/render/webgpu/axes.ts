import type { CameraHelperParams } from 'molstar/lib/mol-canvas3d/helper/camera-helper';
import { addCylinder } from 'molstar/lib/mol-geo/geometry/mesh/builder/cylinder';
import { addSphere } from 'molstar/lib/mol-geo/geometry/mesh/builder/sphere';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh';
import { MeshBuilder } from 'molstar/lib/mol-geo/geometry/mesh/mesh-builder';
import { Text } from 'molstar/lib/mol-geo/geometry/text/text';
import { TextBuilder } from 'molstar/lib/mol-geo/geometry/text/text-builder';
import type { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Shape } from 'molstar/lib/mol-model/shape';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import type { Color } from 'molstar/lib/mol-util/color';
import type { Sign } from '../../../gpu/renderer';
import { MolstarDrawable } from './drawables';

type Axes = Extract<PD.Values<typeof CameraHelperParams>['axes'], { name: 'on' }>['params'];

/** Mol*'s axes in the corner. Mol* draws its own only with WebGL. */
export function axesFor(axes: Axes, camera: Pick<Camera, 'view'>): Sign {
  const length = 100 * axes.scale;
  const radius = axes.radiusScale * length;
  const letters = 100 * axes.labelScale;
  const ways = [Vec3.unitX, Vec3.unitY, Vec3.unitZ];
  const colorOf = (colors: readonly Color[]) => (group: number) => colors[group]!;

  const state = MeshBuilder.createState(512, 256);
  const round = { radiusTop: radius, radiusBottom: radius, radialSegments: 32 };
  ways.forEach((way, group) => {
    const end = Vec3.scale(Vec3(), way, length - letters / 3);
    state.currentGroup = group;
    addSphere(state, end, radius, 2);
    addCylinder(state, Vec3.origin, end, 1, round);
  });
  state.currentGroup = 3;
  addSphere(state, Vec3.origin, radius, 2);
  const rods = Shape.create(
    'Axes',
    {},
    MeshBuilder.getMesh(state),
    colorOf([axes.colorX, axes.colorY, axes.colorZ, axes.originColor]),
    () => 1,
    () => '',
  );

  const builder = TextBuilder.create(axes, 8, 8);
  [axes.labelX, axes.labelY, axes.labelZ].forEach((label, group) => {
    const [x, y, z] = Vec3.scale(Vec3(), ways[group]!, length);
    builder.add(label, x!, y!, z!, 0, letters, group);
  });
  const names = Shape.create(
    'Names of axes',
    {},
    builder.getText(),
    colorOf([axes.labelColorX, axes.labelColorY, axes.labelColorZ]),
    () => 1,
    () => '',
  );

  const objects = [
    Shape.createRenderObject(rods, {
      ...PD.getDefaultValues(Mesh.Params),
      ...axes,
      ignoreLight: true,
      cellSize: 0,
    }),
    Shape.createRenderObject(names, {
      ...PD.getDefaultValues(Text.Params),
      ...axes,
      alpha: axes.labelOpacity,
      cellSize: 0,
    }),
  ];
  return {
    drawables: objects.flatMap((object) => MolstarDrawable.from(object as never) ?? []),
    eye(width, height) {
      // The letters stick out, whichever way they are turned.
      const room = objects[1]!.values.boundingSphere.ref.value.radius;
      const view = Mat4.extractRotation(Mat4.identity(), camera.view);
      Mat4.setTranslation(view, Vec3.create(room - width / 2, room - height / 2, 0));
      const far = 4 * length;
      // One unit is one pixel of the page.
      const projection = Mat4.ortho(
        Mat4(),
        -width / 2,
        width / 2,
        height / 2,
        -height / 2,
        -far,
        far,
      );
      const depths = { near: -far, far, fogNear: far, fogFar: 2 * far };
      return { view, projection, orthographic: true, ...depths };
    },
  };
}
