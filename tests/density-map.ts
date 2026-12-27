import { encodeMsgPack } from 'molstar/lib/mol-io/common/msgpack/encode.js';

/** Where the atom is in the box. */
export const ATOM = [6, 5, 4] as const;
const CELL = [20, 30, 40] as const;
const STEP = 0.5;
export const SAMPLES = [24, 20, 18] as const;
const height = (x: number, y: number, z: number) =>
  Math.exp(-((x - ATOM[0]) ** 2 + (y - ATOM[1]) ** 2 + (z - ATOM[2]) ** 2));

/**
 * One atom as a density server would send it: a box of a 20 × 30 × 40 Å cell. `order` lists the
 * axes from the fastest to the slowest, as the server does.
 */
export function mapOfAtom(
  order: readonly [number, number, number],
  name = '2Fo-Fc',
  corner: readonly [number, number, number] = [0, 0, 0],
): string {
  const values: number[] = [];
  const at = [0, 0, 0];
  for (at[order[2]] = 0; at[order[2]]! < SAMPLES[order[2]]!; at[order[2]]!++)
    for (at[order[1]] = 0; at[order[1]]! < SAMPLES[order[1]]!; at[order[1]]!++)
      for (at[order[0]] = 0; at[order[0]]! < SAMPLES[order[0]]!; at[order[0]]!++)
        values.push(height(at[0]! * STEP, at[1]! * STEP, at[2]! * STEP));
  const vector = (key: string, all: readonly number[]) =>
    order.map((axis, i) => `_volume_data_3d_info.${key}[${i}] ${all[axis]}`);
  const plain = (key: string, all: readonly number[]) =>
    all.map((value, i) => `_volume_data_3d_info.${key}[${i}] ${value}`);
  return [
    'data_SERVER',
    '_density_server_result.is_empty no',
    `data_${name.toUpperCase()}`,
    `_volume_data_3d_info.name ${name}`,
    ...plain('axis_order', order),
    ...vector(
      'origin',
      corner.map((value, i) => value / CELL[i]!),
    ),
    ...vector(
      'dimensions',
      SAMPLES.map((samples, i) => (samples * STEP) / CELL[i]!),
    ),
    ...vector('sample_count', SAMPLES),
    '_volume_data_3d_info.sample_rate 1',
    '_volume_data_3d_info.spacegroup_number 1',
    ...plain('spacegroup_cell_size', CELL),
    ...plain('spacegroup_cell_angles', [90, 90, 90]),
    ...['source', 'sampled'].flatMap((of) => [
      `_volume_data_3d_info.mean_${of} 0`,
      `_volume_data_3d_info.sigma_${of} ${of === 'source' ? 0.2 : 0.1}`,
      `_volume_data_3d_info.min_${of} 0`,
      `_volume_data_3d_info.max_${of} 1`,
    ]),
    'loop_',
    '_volume_data_3d.values',
    ...values.map((value) => value.toFixed(6)),
    '',
  ].join('\n');
}

/** The same map as BinaryCIF, which is what Heme asks the server for. */
export function asBinary(cif: string): Buffer {
  const dataBlocks = cif
    .split(/^data_/m)
    .filter(Boolean)
    .map((block) => {
      const [header, ...lines] = block.trim().split('\n');
      const categories = new Map<string, { name: string; values: string[] }[]>();
      let column: string[] = [];
      for (const line of lines) {
        const [, category, name, value] = /^(_\w+)\.(\S+) ?(.*)$/.exec(line) ?? [];
        if (!category) {
          if (line !== 'loop_') column.push(line);
          continue;
        }
        column = value ? [value] : [];
        categories.set(category, [
          ...(categories.get(category) ?? []),
          { name: name!, values: column },
        ]);
      }
      return {
        header,
        categories: Array.from(categories, ([name, columns]) => ({
          name,
          rowCount: columns[0]!.values.length,
          columns: columns.map((one) => ({
            name: one.name,
            data: { data: one.values, encoding: [] },
            mask: null,
          })),
        })),
      };
    });
  return Buffer.from(encodeMsgPack({ version: '0.3.0', encoder: 'Heme tests', dataBlocks }));
}
