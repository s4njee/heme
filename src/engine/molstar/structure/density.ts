import { CIF } from 'molstar/lib/mol-io/reader/cif';
import { Mat4, Tensor, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh';
import {
  computeMarchingCubesLines,
  computeMarchingCubesMesh,
} from 'molstar/lib/mol-geo/util/marching-cubes/algorithm';
import { volumeFromDensityServerData } from 'molstar/lib/mol-model-formats/volume/density-server';
import { Grid } from 'molstar/lib/mol-model/volume';
import type { DensityStyle, MapKind } from '../../types';
import { within } from './proximity';

export type { MapKind };

/** One map, as plain values so that a worker can take it. */
export interface DensityMap {
  readonly kind: MapKind;
  readonly values: Float32Array;
  /** Samples along the three axes of the cell. */
  readonly size: readonly [number, number, number];
  /** The axes from the one that changes slowest in `values` to the fastest. */
  readonly order: readonly number[];
  /** From sample numbers to ångströms: 16 numbers, column by column. */
  readonly toSpace: readonly number[];
  /** Of the whole map, not only the part that was downloaded, sampled as finely as this is. */
  readonly mean: number;
  readonly sigma: number;
  /** The same for the map at its full detail. A coarser one has flatter peaks. */
  readonly full: { readonly mean: number; readonly sigma: number };
}

const KINDS: Readonly<Record<string, MapKind>> = { '2FO-FC': '2fo-fc', 'FO-FC': 'fo-fc', EM: 'em' };

/** The maps in a density server's answer: two for a crystal, one for cryo-EM. */
export async function readMaps(data: string | Uint8Array<ArrayBuffer>): Promise<DensityMap[]> {
  const parsed = await CIF.parse(data).run();
  if (parsed.isError) throw new Error(`The density map can’t be read: ${parsed.message}`);
  const maps: DensityMap[] = [];
  for (const block of parsed.result.blocks) {
    const kind = KINDS[block.header.toUpperCase()];
    if (!kind) continue;
    const source = CIF.schema.densityServer(block);
    const { grid } = await volumeFromDensityServerData(source).run();
    const { space, data: values } = grid.cells;
    // A box beside a cryo-EM map holds nothing.
    if (values.length === 0) continue;
    const info = source.volume_data_3d_info;
    maps.push({
      kind,
      values: values as unknown as Float32Array,
      size: [space.dimensions[0]!, space.dimensions[1]!, space.dimensions[2]!],
      order: [...space.axisOrderSlowToFast],
      toSpace: [...Grid.getGridToCartesianTransform(grid)],
      mean: info.mean_sampled.value(0),
      sigma: info.sigma_sampled.value(0),
      full: { mean: info.mean_source.value(0), sigma: info.sigma_source.value(0) },
    });
  }
  return maps;
}

/** The value in a map that lies `sigmas` standard deviations from its mean. */
export const levelAt = ({ mean, sigma }: DensityMap, sigmas: number): number =>
  mean + sigmas * sigma;

/**
 * A level that was given for the map at full detail, such as the one its authors recommend, moved
 * to where it falls in this sampling. Without this, a coarse map can lie wholly below it.
 */
export const levelFrom = (map: DensityMap, level: number): number =>
  levelAt(map, (level - map.full.mean) / map.full.sigma);

const spaceOf = ({ size, order }: DensityMap) =>
  Tensor.Space([...size], [...order], Float32Array as never);

/**
 * Lines around everything above `level`, or below it when it is under the mean: six numbers for
 * each, from one end to the other in ångströms. With `around`, which holds three numbers per
 * atom, only the lines within `radius` of an atom stay.
 */
export async function contourLines(
  map: DensityMap,
  level: number,
  around: Float32Array | null = null,
  radius = 2,
): Promise<Float32Array> {
  if (map.size.some((samples) => samples < 2)) return new Float32Array();
  const field = Tensor.create(spaceOf(map), Tensor.Data1(map.values as unknown as number[]));
  const lines = await computeMarchingCubesLines({ isoLevel: level, scalarField: field }).run();
  const toSpace = Mat4.fromArray(Mat4(), map.toSpace as number[], 0);
  const count = lines.lineCount;
  const [starts, ends] = [lines.startBuffer.ref.value, lines.endBuffer.ref.value];
  const segments = new Float32Array(count * 6);
  const at = Vec3();
  for (let line = 0; line < count; line++) {
    // Mol* stores each end four times, once for each corner of the strip it draws.
    Vec3.transformMat4(at, Vec3.fromArray(at, starts, line * 12), toSpace);
    segments.set(at, line * 6);
    Vec3.transformMat4(at, Vec3.fromArray(at, ends, line * 12), toSpace);
    segments.set(at, line * 6 + 3);
  }
  return around ? near(segments, around, radius) : segments;
}

/** The segments with both ends within `radius` of an atom. */
function near(segments: Float32Array, atoms: Float32Array, radius: number): Float32Array {
  const points = segments.length / 3;
  const isNear = pointsNear(segments, atoms, radius);
  const kept = new Float32Array(segments.length);
  let length = 0;
  for (let point = 0; point < points; point += 2) {
    if (!isNear[point] || !isNear[point + 1]) continue;
    kept.set(segments.subarray(point * 3, point * 3 + 6), length);
    length += 6;
  }
  return kept.slice(0, length);
}

/** For each point, whether an atom is within `radius` of it. */
function pointsNear(
  positions: Float32Array,
  atoms: Float32Array,
  radius: number,
): ArrayLike<number | boolean> {
  const [points, targets] = [positions.length / 3, atoms.length / 3];
  if (points === 0 || targets === 0) return new Uint8Array(points);
  const all = new Float32Array(positions.length + atoms.length);
  all.set(positions);
  all.set(atoms, positions.length);
  const isPoint = new Uint8Array(points + targets).fill(1, 0, points);
  const isAtom = new Uint8Array(points + targets).fill(1, points);
  return within(all, isPoint, isAtom, radius);
}

/** Triangles around everything above `level`, or below it when it is under the mean. */
export interface ContourSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/** The same as `contourLines`, as a closed surface: with `around`, only what is near an atom. */
export async function contourSurface(
  map: DensityMap,
  level: number,
  around: Float32Array | null = null,
  radius = 2,
): Promise<ContourSurface> {
  if (map.size.some((samples) => samples < 2)) return EMPTY;
  const field = Tensor.create(spaceOf(map), Tensor.Data1(map.values as unknown as number[]));
  const mesh = await computeMarchingCubesMesh({ isoLevel: level, scalarField: field }).run();
  const toSpace = Mat4.fromArray(Mat4(), map.toSpace as number[], 0);
  const vertices = mesh.vertexBuffer.ref.value;
  const at = Vec3();
  for (let vertex = 0; vertex < mesh.vertexCount; vertex++) {
    Vec3.transformMat4(at, Vec3.fromArray(at, vertices, vertex * 3), toSpace);
    vertices.set(at, vertex * 3);
  }
  // The cells of crystals can be skewed, which turns normals differently from positions.
  Mesh.computeNormals(mesh);
  const positions = vertices.slice(0, mesh.vertexCount * 3);
  const normals = mesh.normalBuffer.ref.value.slice(0, mesh.vertexCount * 3);
  const indices = mesh.indexBuffer.ref.value.slice(0, mesh.triangleCount * 3);
  if (!around) return { positions, normals, indices };
  const isNear = pointsNear(positions, around, radius);
  let length = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    if (!isNear[a] || !isNear[b] || !isNear[c]) continue;
    indices.set([a, b, c], length);
    length += 3;
  }
  return { positions, normals, indices: indices.slice(0, length) };
}

const EMPTY: ContourSurface = {
  positions: new Float32Array(),
  normals: new Float32Array(),
  indices: new Uint32Array(),
};

/** What the worker needs to draw one level of a map. */
export interface ContourJob {
  readonly map: DensityMap;
  readonly level: number;
  readonly around: Float32Array | null;
  readonly radius: number;
  readonly style: Exclude<DensityStyle, 'mist'>;
}

/** What to draw: lines, or a surface. */
export type Contour = { readonly lines: Float32Array } | ContourSurface;

export async function computeContour({
  map,
  level,
  around,
  radius,
  style,
}: ContourJob): Promise<Contour> {
  if (style === 'surface') return contourSurface(map, level, around, radius);
  return { lines: await contourLines(map, level, around, radius) };
}

/** The other way around: a value in this sampling as it would be in the map at full detail. */
export const levelOf = (map: DensityMap, value: number): number =>
  map.full.mean + ((value - map.mean) / map.sigma) * map.full.sigma;

/** The value of a map at each atom. NaN for atoms outside the part we have. */
export function valuesAt(map: DensityMap, atoms: Float32Array): Float32Array {
  const space = spaceOf(map);
  const toGrid = Mat4.invert(Mat4(), Mat4.fromArray(Mat4(), map.toSpace as number[], 0))!;
  const [ni, nj, nk] = map.size;
  const value = (i: number, j: number, k: number) => space.get(map.values as never, i, j, k);
  const at = Vec3();
  return Float32Array.from({ length: atoms.length / 3 }, (_, atom) => {
    Vec3.transformMat4(at, Vec3.fromArray(at, atoms, atom * 3), toGrid);
    return Grid.trilinearlyInterpolate(at, ni, nj, nk, false, value);
  });
}

/** The same in σ above the mean. */
export const sigmasAt = (map: DensityMap, atoms: Float32Array): Float32Array =>
  valuesAt(map, atoms).map((value) => (value - map.mean) / map.sigma);
