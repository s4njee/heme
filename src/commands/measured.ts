import type { MeasuredPoint, MeasuredValue } from '../engine';
import { toCsvText } from '../util/csv';
import { count } from '../util/text';

/** Where a distance ends, such as “HIS 87 NE2, chain A”, or “middle of 6 atoms of PHE 43, …”. */
export function describePoint(point: MeasuredPoint, withObject: boolean): string {
  const residue = `${point.residueName} ${point.residueNumber}`.trim();
  const place = [
    point.chain && `chain ${point.chain}`,
    point.copy && `copy ${point.copy}`,
    withObject && point.object,
  ].filter(Boolean);
  if (point.atoms === 1) return [`${residue} ${point.atomName}`, ...place].join(', ');
  const of = [residue, ...place].filter(Boolean).join(', ');
  return `middle of ${count(point.atoms, 'atom')}${of ? ` of ${of}` : ''}`;
}

export function formatValue({ kind, value }: Pick<MeasuredValue, 'kind' | 'value'>): string {
  return kind === 'distance' ? `${value.toFixed(2)} Å` : `${value.toFixed(1)}°`;
}

/** A table for spreadsheets. */
export function toCsv(values: readonly MeasuredValue[]): string {
  const columns = Math.max(...values.map(({ points }) => points.length));
  const numbers = Array.from({ length: columns }, (_, i) => i);
  const head = ['name', 'kind', ...numbers.map((i) => `atom ${i + 1}`), 'value', 'unit'];
  const rows = values.map((one) => [
    one.name,
    one.kind,
    ...numbers.map((i) => (one.points[i] ? describePoint(one.points[i], true) : '')),
    one.value.toFixed(one.kind === 'distance' ? 3 : 2),
    one.kind === 'distance' ? 'Å' : 'degrees',
  ]);
  return toCsvText([head, ...rows]);
}
