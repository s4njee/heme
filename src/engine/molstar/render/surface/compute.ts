import {
  computeMarchingCubesLines,
  computeMarchingCubesMesh,
} from 'molstar/lib/mol-geo/util/marching-cubes/algorithm';
import { Lines } from 'molstar/lib/mol-geo/geometry/lines/lines';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh';
import { OrderedSet } from 'molstar/lib/mol-data/int';
import type { PositionData } from 'molstar/lib/mol-math/geometry/common';
import { GaussianDensityCPU } from 'molstar/lib/mol-math/geometry/gaussian-density/cpu';
import { calcMolecularSurface } from 'molstar/lib/mol-math/geometry/molecular-surface';
import { Box3D, Sphere3D } from 'molstar/lib/mol-math/geometry';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { SyncRuntimeContext } from 'molstar/lib/mol-task/execution/synchronous';
import type { SurfaceShape } from '../../../types';

/** Atoms that share one surface. */
export interface SurfacePart {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly radius: Float32Array;
  /** What to call each atom in the result, or HIDDEN if it only gets in the way of the others. */
  readonly id: Float32Array;
}

/** Mol*'s mark for “leave out the surface here”. */
export const HIDDEN = -2;

export interface SurfaceJob {
  readonly look: 'solid' | 'mesh' | 'dots';
  readonly shape: SurfaceShape;
  /** Of the solvent, in ångströms. */
  readonly probe: number;
  readonly parts: readonly SurfacePart[];
}

export interface SurfaceResult {
  /** Corners of triangles, starts of lines, or dots: x, y and z of each. */
  readonly points: Float32Array;
  /** For triangles only. */
  readonly normals: Float32Array;
  readonly triangles: Uint32Array;
  /** Where each line ends. */
  readonly ends: Float32Array;
  /** The atom that each point belongs to. */
  readonly ids: Float32Array;
}

const DOTS_PER_ATOM = 92;
const SMOOTHNESS = 1.5;
/** Between points of the grid, in ångströms. Wider for large molecules, to stay within MAX_CELLS. */
const FINEST = { solid: 0.4, mesh: 0.8 } as const;
const MAX_CELLS = 4e6;

/** Everything slow about surfaces. It knows nothing of structures, so it can run in a worker. */
export async function computeSurface(job: SurfaceJob): Promise<SurfaceResult> {
  const results: SurfaceResult[] = [];
  for (const part of job.parts) {
    if (job.look === 'dots') results.push(dotsOn(part, job));
    else if (job.look === 'mesh') results.push(await linesOn(part, job));
    else results.push(await trianglesOn(part, job));
  }
  return results.length === 1 ? results[0]! : join(results);
}

async function trianglesOn(part: SurfacePart, job: SurfaceJob): Promise<SurfaceResult> {
  const { transform, ...field } = await fieldOf(part, job);
  const mesh = await computeMarchingCubesMesh(field).run();
  Mesh.transform(mesh, transform);
  return {
    ...nothing(),
    points: mesh.vertexBuffer.ref.value.slice(0, mesh.vertexCount * 3),
    normals: mesh.normalBuffer.ref.value.slice(0, mesh.vertexCount * 3),
    triangles: mesh.indexBuffer.ref.value.slice(0, mesh.triangleCount * 3),
    ids: mesh.groupBuffer.ref.value.slice(0, mesh.vertexCount),
  };
}

async function linesOn(part: SurfacePart, job: SurfaceJob): Promise<SurfaceResult> {
  const { transform, ...field } = await fieldOf(part, job);
  const lines = await computeMarchingCubesLines(field).run();
  Lines.transform(lines, transform);
  // Mol* writes each line four times, once for every corner of the strip that draws it.
  const every4th = (values: ArrayLike<number>, size: number) => {
    const picked = new Float32Array(lines.lineCount * size);
    for (let i = 0; i < picked.length; i++) {
      picked[i] = values[Math.floor(i / size) * 4 * size + (i % size)]!;
    }
    return picked;
  };
  return {
    ...nothing(),
    points: every4th(lines.startBuffer.ref.value, 3),
    ends: every4th(lines.endBuffer.ref.value, 3),
    ids: every4th(lines.groupBuffer.ref.value, 1),
  };
}

/** Dots on the sphere around each atom, where no other atom covers them. */
function dotsOn(part: SurfacePart, { shape, probe }: SurfaceJob): SurfaceResult {
  const { x, y, z, id } = part;
  const radius = shape === 'accessible' ? part.radius.map((r) => r + probe) : part.radius;
  const largest = radius.reduce((a, b) => Math.max(a, b), 0);
  const cells = new Map<string, number[]>();
  const cellOf = (value: number) => Math.floor(value / (2 * largest));
  for (let i = 0; i < x.length; i++) {
    const key = `${cellOf(x[i]!)},${cellOf(y[i]!)},${cellOf(z[i]!)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  }
  const directions = spread(DOTS_PER_ATOM);
  const points: number[] = [];
  const ids: number[] = [];
  for (let i = 0; i < x.length; i++) {
    if (!isShown(id[i]!)) continue;
    const neighbours: number[] = [];
    const [cx, cy, cz] = [cellOf(x[i]!), cellOf(y[i]!), cellOf(z[i]!)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const j of cells.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
            const apart = Math.hypot(x[j]! - x[i]!, y[j]! - y[i]!, z[j]! - z[i]!);
            if (j !== i && apart < radius[i]! + radius[j]!) neighbours.push(j);
          }
        }
      }
    }
    for (const [ux, uy, uz] of directions) {
      const [px, py, pz] = [
        x[i]! + ux * radius[i]!,
        y[i]! + uy * radius[i]!,
        z[i]! + uz * radius[i]!,
      ];
      const covers = (j: number) =>
        (x[j]! - px) ** 2 + (y[j]! - py) ** 2 + (z[j]! - pz) ** 2 < radius[j]! ** 2;
      if (neighbours.some(covers)) continue;
      points.push(px, py, pz);
      ids.push(id[i]!);
    }
  }
  return { ...nothing(), points: Float32Array.from(points), ids: Float32Array.from(ids) };
}

/** Made anew each time, because a worker gives its arrays away with the result. */
function nothing() {
  return {
    points: new Float32Array(),
    normals: new Float32Array(),
    triangles: new Uint32Array(),
    ends: new Float32Array(),
  };
}

/** A grid of numbers around the atoms that are shown, and the level at which the surface lies. */
async function fieldOf(whole: SurfacePart, job: SurfaceJob) {
  const accessible = job.shape === 'accessible';
  // Farther out than the atoms, a solvent-accessible surface is that of larger atoms.
  const extra = accessible ? job.probe : 0;
  const probeRadius = accessible || job.shape === 'gaussian' ? 0 : job.probe;
  const largest = whole.radius.reduce((a, b) => Math.max(a, b), 0) + extra;

  const box = Box3D.setEmpty(Box3D());
  whole.id.forEach((id, i) => {
    if (isShown(id)) Box3D.add(box, Vec3.create(whole.x[i]!, whole.y[i]!, whole.z[i]!));
  });
  const { x, y, z, id, radius } = nearby(whole, box, 3 * (largest + probeRadius));
  const position: PositionData = { indices: OrderedSet.ofBounds(0, x.length), x, y, z, id };

  const [wide, high, deep] = Box3D.size(Vec3(), box).map((side) => side + 4 * largest);
  const finest = FINEST[job.look === 'mesh' ? 'mesh' : 'solid'];
  const resolution = Math.max(finest, Math.cbrt((wide! * high! * deep!) / MAX_CELLS));

  if (job.shape === 'gaussian') {
    const props = { resolution, radiusOffset: 0, smoothness: SMOOTHNESS };
    const { field, idField, transform } = await GaussianDensityCPU(
      SyncRuntimeContext,
      position,
      box,
      (i) => radius[i]!,
      props,
    );
    return { isoLevel: Math.exp(-SMOOTHNESS), scalarField: field, idField, transform };
  }
  const all = Box3D.setEmpty(Box3D());
  for (let i = 0; i < x.length; i++) Box3D.add(all, Vec3.create(x[i]!, y[i]!, z[i]!));
  const { field, idField, transform } = await calcMolecularSurface(
    SyncRuntimeContext,
    { ...position, id, radius: radius.map((r) => r + extra + probeRadius) },
    { box: all, sphere: Sphere3D.fromBox3D(Sphere3D(), all) },
    largest,
    box,
    { resolution, probeRadius, probePositions: resolution < 0.7 ? 36 : 24 },
  );
  return { isoLevel: probeRadius, scalarField: field, idField, transform };
}

/** Leave out the atoms that are too far from `box` to matter. */
function nearby(part: SurfacePart, box: Box3D, reach: number): SurfacePart {
  const kept: number[] = [];
  const within = (at: number, axis: number) =>
    at > box.min[axis]! - reach && at < box.max[axis]! + reach;
  for (let i = 0; i < part.x.length; i++) {
    if (within(part.x[i]!, 0) && within(part.y[i]!, 1) && within(part.z[i]!, 2)) kept.push(i);
  }
  const pick = (values: Float32Array) => Float32Array.from(kept, (i) => values[i]!);
  return {
    x: pick(part.x),
    y: pick(part.y),
    z: pick(part.z),
    radius: pick(part.radius),
    id: pick(part.id),
  };
}

function isShown(id: number): boolean {
  return id >= 0;
}

/** Directions that are spread evenly over a sphere, along a spiral. */
function spread(count: number): [number, number, number][] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * i + 1) / count;
    const around = Math.sqrt(1 - y * y);
    return [Math.cos(golden * i) * around, y, Math.sin(golden * i) * around];
  });
}

function join(results: readonly SurfaceResult[]): SurfaceResult {
  let before = 0;
  const triangles = results.map((result) => {
    const moved = result.triangles.map((corner) => corner + before);
    before += result.ids.length;
    return moved;
  });
  const floats = (key: 'points' | 'normals' | 'ends' | 'ids') =>
    concat(
      Float32Array,
      results.map((result) => result[key]),
    );
  return {
    points: floats('points'),
    normals: floats('normals'),
    ends: floats('ends'),
    ids: floats('ids'),
    triangles: concat(Uint32Array, triangles),
  };
}

function concat<T extends Float32Array | Uint32Array>(
  type: new (length: number) => T,
  parts: readonly T[],
): T {
  const all = new type(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
