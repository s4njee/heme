import type { Engine, ResidueRef } from '../engine';
import { INTERACTION_NAMES } from '../engine/interactions';
import { count } from '../util/text';
import { compositionOf } from './composition';
import { regionOf } from './ramachandran';

/** What can be saved as a table. */
export const TABLES = [
  'interactions',
  'focus',
  'torsions',
  'b_factors',
  'areas',
  'disulfides',
  'distances',
  'ca_distances',
  'composition',
  'alignment',
  'rmsf',
] as const;
export type TableName = (typeof TABLES)[number];

type Asked = Pick<
  Engine,
  | 'interactionList'
  | 'focused'
  | 'torsions'
  | 'residues'
  | 'areas'
  | 'disulfides'
  | 'distances'
  | 'objects'
  | 'comparison'
  | 'fluctuations'
>;

const PLACE = ['object', 'copy', 'chain', 'residue', 'number'];
const placeOf = ({ object, copy, chain, residueName, residueNumber }: ResidueRef) => [
  object,
  copy === null ? '' : String(copy),
  chain,
  residueName,
  residueNumber,
];
const twice = (names: readonly string[]) =>
  [1, 2].flatMap((side) => names.map((name) => `${name} ${side}`));

/**
 * A table as rows of text, the first of which says what the columns are. `selection` is the name
 * of a set for interactions. Only the first row is there if there is nothing to say.
 */
export async function tableOf(
  table: TableName,
  engine: Asked,
  selection: string,
): Promise<string[][]> {
  switch (table) {
    case 'interactions': {
      const wanted = selection.trim();
      const all = !wanted || wanted.toLowerCase() === 'all';
      return [
        ['set', 'type', ...twice([...PLACE, 'atoms']), 'distance (Å)'],
        ...engine
          .interactionList(all ? undefined : wanted)
          .map(({ name, kind, from, to, distance }) => [
            name,
            INTERACTION_NAMES[kind],
            ...placeOf(from),
            from.atomNames.join(' '),
            ...placeOf(to),
            to.atomNames.join(' '),
            distance.toFixed(2),
          ]),
      ];
    }
    case 'focus': {
      const focus = engine.focused();
      const across = focus?.kind === 'interface';
      const head = [...PLACE, 'closest (Å)', 'interactions'];
      return [
        across ? ['side', ...head, 'buried (Å²)'] : head,
        ...(focus?.residues ?? []).map((residue) => {
          const row = [
            ...placeOf(residue),
            Number.isFinite(residue.distance) ? residue.distance.toFixed(2) : '',
            residue.kinds.map((kind) => INTERACTION_NAMES[kind]).join('; '),
          ];
          return across ? [focus.titles[residue.side]!, ...row, residue.buried.toFixed(1)] : row;
        }),
      ];
    }
    case 'torsions':
      return [
        [...PLACE, 'φ (°)', 'ψ (°)', 'map', 'region'],
        ...engine
          .torsions(selection)
          .map((one) => [
            ...placeOf(one),
            one.phi.toFixed(1),
            one.psi.toFixed(1),
            one.class.replace('_', '-'),
            regionOf(one.class, one.phi, one.psi),
          ]),
      ];
    case 'b_factors': {
      const predicted = new Set(engine.objects().flatMap((o) => (o.predicted ? [o.name] : [])));
      const residues = engine.residues(selection).filter(({ molecule }) => molecule !== 'water');
      const all = residues.length > 0 && residues.every(({ object }) => predicted.has(object));
      return [
        [...PLACE, 'code', all ? 'pLDDT' : 'B-factor (Å²)'],
        ...residues.map((one) => [...placeOf(one), one.code, one.b.toFixed(2)]),
      ];
    }
    case 'areas':
      return [
        [...PLACE, 'accessible (Å²)', 'of the most (%)'],
        ...(await engine.areas(selection)).map((one) => [
          ...placeOf(one),
          one.area.toFixed(1),
          one.relative === null ? '' : (one.relative * 100).toFixed(0),
        ]),
      ];
    case 'disulfides':
      return [
        [...twice(PLACE), 'S–S (Å)', 'χ3 (°)'],
        ...engine
          .disulfides(selection)
          .map(({ from, to, distance, dihedral }) => [
            ...placeOf(from),
            ...placeOf(to),
            distance.toFixed(2),
            dihedral.toFixed(1),
          ]),
      ];
    case 'distances':
    case 'ca_distances': {
      const closest = table === 'distances';
      const { residues, distances } = engine.distances(selection, closest ? 'closest' : 'trace');
      const names = residues.map((one) =>
        placeOf(one)
          .filter(Boolean)
          .slice(residues[0]!.object === one.object ? 1 : 0)
          .join(' '),
      );
      return [
        [closest ? 'closest atoms (Å)' : 'Cα (Å)', ...names],
        ...names.map((name, i) => [
          name,
          ...names.map((_, j) => distances[i * names.length + j]!.toFixed(1)),
        ]),
      ];
    }
    case 'composition': {
      const found = compositionOf(engine.residues(selection));
      if (!found) return [['residue', 'code', 'count']];
      return [
        ['residue', 'code', 'count'],
        ...found.counts.map(({ name, code, count: number }) => [name, code, String(number)]),
        ['all', '', String(found.residues)],
        ['weight (Da)', '', found.weight.toFixed(0)],
        ['net charge at pH 7', '', found.charge.toFixed(1)],
        ...(found.isoelectric === null ? [] : [['pI', '', found.isoelectric.toFixed(2)]]),
      ];
    }
    case 'alignment':
      return [
        [...twice(PLACE), 'identical', 'distance (Å)'],
        ...(engine.comparison()?.pairs ?? []).map(({ mobile, target, identical, distance }) => [
          ...placeOf(mobile),
          ...placeOf(target),
          identical ? 'yes' : 'no',
          distance?.toFixed(2) ?? '',
        ]),
      ];
    case 'rmsf':
      return [
        [...PLACE, 'RMSF (Å)'],
        ...(await engine.fluctuations(selection)).map((one) => [
          ...placeOf(one),
          one.rmsf.toFixed(3),
        ]),
      ];
  }
}

/** “12 rows” without the first. */
export const countRows = (rows: readonly unknown[]) => count(Math.max(0, rows.length - 1), 'row');
