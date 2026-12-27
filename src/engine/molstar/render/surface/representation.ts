import { OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import type { Lines } from 'molstar/lib/mol-geo/geometry/lines/lines';
import { LinesBuilder } from 'molstar/lib/mol-geo/geometry/lines/lines-builder';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh';
import { Points } from 'molstar/lib/mol-geo/geometry/points/points';
import { Sphere3D } from 'molstar/lib/mol-math/geometry';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { type ElementIndex, type Structure, Unit } from 'molstar/lib/mol-model/structure';
import {
  ComplexRepresentation,
  type StructureRepresentationProvider,
} from 'molstar/lib/mol-repr/structure/representation';
import {
  ComplexLinesParams,
  ComplexLinesVisual,
  ComplexMeshParams,
  ComplexMeshVisual,
  ComplexPointsParams,
  ComplexPointsVisual,
} from 'molstar/lib/mol-repr/structure/complex-visual';
import {
  eachSerialElement,
  ElementIterator,
  getSerialElementLoci,
} from 'molstar/lib/mol-repr/structure/visual/util/element';
import { getPhysicalRadius } from 'molstar/lib/mol-theme/size/physical';
import { ValueCell } from 'molstar/lib/mol-util';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import { type DrawingOptions, HYDROGENS, SURFACE_SHAPES } from '../../../types';
import { type Atoms, classifyAtoms } from '../../structure/atoms';
import { drawableFlags } from '../../structure/drawable';
import { compute } from './client';
import { HIDDEN, type SurfaceJob, type SurfacePart, type SurfaceResult } from './compute';

type Look = SurfaceJob['look'];

/** What a surface depends on besides its atoms. Changing any of these computes it again. */
const SurfaceParams = {
  shape: PD.Select('excluded', PD.arrayToOptions([...SURFACE_SHAPES])),
  probe: PD.Numeric(1.4),
  hydrogens: PD.Select('all', PD.arrayToOptions([...HYDROGENS])),
  alternate: PD.Text('all'),
};
type SurfaceProps = PD.Values<typeof SurfaceParams>;

const MeshParams = { ...ComplexMeshParams, ...SurfaceParams };
const LinesParams = { ...ComplexLinesParams, ...SurfaceParams };
const PointsParams = { ...ComplexPointsParams, ...SurfaceParams };

const shared = {
  createLocationIterator: ElementIterator.fromStructure,
  getLoci: getSerialElementLoci,
  eachLocation: eachSerialElement,
  setUpdateState(state: { createGeometry: boolean }, next: SurfaceProps, now: SurfaceProps) {
    state.createGeometry = (Object.keys(SurfaceParams) as (keyof SurfaceProps)[]).some(
      (key) => next[key] !== now[key],
    );
  },
};

const SolidVisual = (materialId: number) =>
  ComplexMeshVisual<typeof MeshParams>(
    {
      ...shared,
      defaultProps: PD.getDefaultValues(MeshParams),
      async createGeometry(_ctx, structure, _theme, props, before) {
        const { points, normals, triangles, ids } = await surfaceOf('solid', structure, props);
        const count = triangles.length / 3;
        const mesh = Mesh.create(points, triangles, normals, ids, ids.length, count, before);
        // Each point of a triangle takes the colour of the corner nearest to it.
        ValueCell.updateIfChanged(mesh.varyingGroup, true);
        mesh.setBoundingSphere(sphereAround(structure, props));
        return mesh;
      },
    },
    materialId,
  );

const MeshVisual = (materialId: number) =>
  ComplexLinesVisual<typeof LinesParams>(
    {
      ...shared,
      defaultProps: PD.getDefaultValues(LinesParams),
      async createGeometry(_ctx, structure, _theme, props, before) {
        const { points, ends, ids } = await surfaceOf('mesh', structure, props);
        const builder = LinesBuilder.create(ids.length, 1024, before);
        for (let line = 0; line < ids.length; line++) {
          const i = line * 3;
          builder.add(
            points[i]!,
            points[i + 1]!,
            points[i + 2]!,
            ends[i]!,
            ends[i + 1]!,
            ends[i + 2]!,
            ids[line]!,
          );
        }
        const lines: Lines = builder.getLines();
        lines.setBoundingSphere(sphereAround(structure, props));
        return lines;
      },
    },
    materialId,
  );

const DotsVisual = (materialId: number) =>
  ComplexPointsVisual<typeof PointsParams>(
    {
      ...shared,
      defaultProps: PD.getDefaultValues(PointsParams),
      async createGeometry(_ctx, structure, _theme, props, before) {
        const { points, ids } = await surfaceOf('dots', structure, props);
        const dots = Points.create(points, ids, ids.length, before);
        dots.setBoundingSphere(sphereAround(structure, props));
        return dots;
      },
    },
    materialId,
  );

function sphereAround(structure: Structure, { probe }: SurfaceProps): Sphere3D {
  return Sphere3D.expand(Sphere3D(), structure.boundary.sphere, 2 + 2 * probe);
}

function surfaceOf(look: Look, structure: Structure, props: SurfaceProps): Promise<SurfaceResult> {
  const { shape, probe, hydrogens, alternate } = props as SurfaceProps & DrawingOptions;
  const parts = partsOf(structure, { hydrogens, alternate });
  return compute('surface', { look, shape, probe, parts });
}

/**
 * As in PyMOL, the surface of part of a protein is a piece of the whole protein's, open where the
 * rest goes on. Ligands and ions have closed surfaces of their own, which leaves pockets empty.
 */
function partsOf(
  structure: Structure,
  filter: Pick<DrawingOptions, 'hydrogens' | 'alternate'>,
): SurfacePart[] {
  const { cumulativeUnitElementCount: before } = structure.serialMapping;
  const idOf = (unit: Unit, element: ElementIndex) => {
    const at = structure.unitIndexMap.get(unit.id);
    if (at === undefined) return HIDDEN;
    const index = SortedArray.indexOf(structure.units[at]!.elements, element);
    return index < 0 ? HIDDEN : before[at]! + index;
  };
  const collect = (atoms: Atoms, part: Collected, isWanted: (id: number) => boolean) => {
    const at = Vec3();
    for (const { unit, indices } of atoms.elements) {
      const flags = Unit.isAtomic(unit) ? drawableFlags(unit.model, filter) : null;
      OrderedSet.forEach(indices, (i) => {
        const element = unit.elements[i]!;
        const id = idOf(unit, element);
        if (!isWanted(id) || flags?.[element] === 0) return;
        unit.conformation.position(element, at);
        part.x.push(at[0]!);
        part.y.push(at[1]!);
        part.z.push(at[2]!);
        part.radius.push(getPhysicalRadius(unit, element));
        part.id.push(id);
      });
    }
  };
  const whole = classifyAtoms(structure.root);
  const [polymer, others] = [emptyPart(), emptyPart()];
  collect(whole.polymer, polymer, () => true);
  for (const atoms of [whole.ligand, whole.ion]) collect(atoms, others, (id) => id !== HIDDEN);
  return [polymer, others]
    .filter(({ id }) => id.some((one) => one !== HIDDEN))
    .map(({ x, y, z, radius, id }) => ({
      x: Float32Array.from(x),
      y: Float32Array.from(y),
      z: Float32Array.from(z),
      radius: Float32Array.from(radius),
      id: Float32Array.from(id),
    }));
}

type Collected = Record<'x' | 'y' | 'z' | 'radius' | 'id', number[]>;

function emptyPart(): Collected {
  return { x: [], y: [], z: [], radius: [], id: [] };
}

function provider(name: string, label: string, look: Look) {
  const params = { solid: MeshParams, mesh: LinesParams, dots: PointsParams }[look];
  const visual = { solid: SolidVisual, mesh: MeshVisual, dots: DotsVisual }[look];
  return {
    name,
    label,
    description: '',
    getParams: () => params,
    factory: (ctx: never, getParams: never) =>
      ComplexRepresentation(label, ctx, getParams, visual as never),
    defaultValues: PD.getDefaultValues(params),
    defaultColorTheme: { name: 'uniform' },
    defaultSizeTheme: { name: 'uniform' },
    isApplicable: (structure: Structure) => structure.elementCount > 0,
  } as unknown as StructureRepresentationProvider<PD.Params>;
}

export const SURFACES = [
  provider('heme-surface', 'Surface', 'solid'),
  provider('heme-mesh', 'Mesh', 'mesh'),
  provider('heme-dots', 'Dots', 'dots'),
];
