import {
  type ElementIndex,
  type Model,
  type StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { onRamp } from '../../color';
import type {
  Charge,
  Coloring,
  Legend,
  MoleculePalette,
  MoleculeType,
  Polarity,
  ResidueType,
  Rgb,
  SpectrumProperty,
} from '../../types';
import { sentenceCase } from '../../../util/text';
import { Atoms, copyOf, countCopies } from './atoms';
import { domainsOf } from './domains';
import { forEachResidue } from './peculiarities';
import {
  aminoAcidAt,
  baseAt,
  isPolymer,
  isPolymerNucleic,
  isPolymerProtein,
  isPredicted,
  moleculeType,
  secondaryStructure,
} from './residues';

type Location = StructureElement.Location;

/** Atoms of one object that are to be coloured. */
export interface Part {
  readonly atoms: Atoms;
  readonly name: string;
  /** Its place among the objects. */
  readonly index: number;
  readonly chains: readonly string[];
  readonly state: number;
  readonly states: number;
}

/** The values at the first and last colours of a ramp. */
export interface Range {
  readonly low: number;
  readonly high: number;
}

export interface Context {
  readonly palette: MoleculePalette;
  /** By atom, for `electrostatic`. */
  readonly potentials?: Values;
  /** By atom, for `deviation`. */
  readonly deviations?: Values;
  /** Use this instead of the atoms' own, to colour more atoms on the same scale. */
  readonly range?: Range;
}

/** One value for each atom of a model; NaN for atoms to leave alone. */
export type Values = ReadonlyMap<Model, Float32Array>;

/** A colouring that has been worked out for particular atoms. */
export interface Paint {
  readonly coloring: Coloring;
  /** Null to leave an atom as it is. */
  color(location: Location): Rgb | null;
  /** The same colour on a light background. */
  onLight(color: Rgb): Rgb;
  /** Null for schemes that only tell things apart, such as chains. */
  readonly legend: Legend | null;
  /** The legend is a standard one, so it lists colours that aren't in use as well. */
  readonly complete?: boolean;
  readonly range?: Range;
  /** It gives the copies in an assembly different colours. */
  readonly byCopy?: boolean;
}

export function preparePaint(coloring: Coloring, parts: readonly Part[], context: Context): Paint {
  const { palette } = context;
  const { onLight } = palette;
  const plain = (color: Paint['color'], light = onLight): Paint => ({
    coloring,
    color,
    onLight: light,
    legend: null,
  });
  const inTurn = (i: number) => palette.chains[i % palette.chains.length]!;
  const same = (color: Rgb) => color;
  const keys = (title: string, all: readonly Key[], keyAt: KeyAt, note?: string) =>
    keyed(coloring, palette, { title, note, all, keyAt });
  const ramp = (title: string, details: Omit<RampDetails, 'title'>) =>
    ramped(coloring, context, { title, ...details });

  switch (coloring.kind) {
    case 'uniform':
      return plain(() => coloring.color, same);

    case 'element': {
      const { keepCarbons, carbon } = coloring;
      return plain(
        (location) => {
          const element = String(Props.atom.type_symbol(location)).toUpperCase();
          if (element === 'C' && keepCarbons) return null;
          if (element === 'C' && carbon !== undefined) return carbon;
          return palette.elements[element] ?? palette.otherElement;
        },
        (color) => (color === carbon && carbon !== palette.ligandCarbon ? color : onLight(color)),
      );
    }

    case 'chain': {
      const chains = byModel(parts, (part) => part.chains);
      return plain((location) => {
        const order = chains.get(location.unit.model) ?? [];
        return inTurn(Math.max(0, order.indexOf(Props.chain.auth_asym_id(location))));
      });
    }

    case 'domain':
      return plain((location) => {
        const { unit, element } = location;
        if (!Unit.isAtomic(unit)) return null;
        const domain = domainsOf(unit.model)[unit.residueIndex[element]!]!;
        return domain < 0 ? null : inTurn(domain);
      });

    case 'object': {
      const all = parts.map(({ name, index }) => ({ label: name, color: inTurn(index) }));
      const places = byModel(parts, (_, i) => i);
      return keys('Object', all, ({ unit }) => places.get(unit.model) ?? -1);
    }

    case 'copy': {
      const most = Math.max(...parts.map(({ atoms }) => countCopies(atoms.structure)));
      const all = Array.from({ length: most }, (_, i) => ({
        label: `Copy ${i + 1}`,
        color: inTurn(i),
      }));
      const paint = keys('Copy in the assembly', all, ({ structure, unit }) =>
        countCopies(structure) > 1 ? copyOf(structure, unit) - 1 : -1,
      );
      return { ...paint, byCopy: true };
    }

    case 'entity': {
      const { all, keyAt } = entities(parts, inTurn);
      return keys('Molecule', all, keyAt);
    }

    case 'molecule':
      return keys(
        'Kind of molecule',
        MOLECULES.map(([type, label]) => ({ label, color: palette.molecules[type] })),
        (location) => {
          const type = moleculeType(location);
          return MOLECULES.findIndex(([one]) => one === type);
        },
      );

    case 'ss': {
      const { helix, strand, loop } = { ...palette.secondary, ...coloring.colors };
      const colors = [helix, strand, loop];
      const chosen = Object.values(coloring.colors ?? {});
      const paint = keys(
        'Secondary structure',
        ['Helix', 'Strand', 'Loop'].map((label, i) => ({ label, color: colors[i]! })),
        // Nothing, for what isn't protein, is in no place at all.
        (location) => ['H', 'S', 'L'].indexOf(secondaryStructure(location)),
      );
      return { ...paint, onLight: (color) => (chosen.includes(color) ? color : onLight(color)) };
    }

    case 'residue_type':
      return keys(
        'Type of residue',
        RESIDUES.map(([type, label]) => ({ label, color: palette.residues[type] })),
        (location) => {
          const type = aminoAcidAt(location)?.type ?? baseAt(location);
          return RESIDUES.findIndex(([one]) => one === type);
        },
      );

    case 'polarity':
      return keys(
        'Polarity of side chains',
        POLARITIES.map(([type, label]) => ({ label, color: palette.polarity[type] })),
        (location) => {
          const type = aminoAcidAt(location)?.polarity;
          return POLARITIES.findIndex(([one]) => one === type);
        },
      );

    case 'charge':
      return keys(
        'Charge at pH 7',
        CHARGES.map(([type, label]) => ({ label, color: palette.charge[type] })),
        (location) => {
          const type = isPolymerNucleic(location) ? 'negative' : aminoAcidAt(location)?.charge;
          return CHARGES.findIndex(([one]) => one === type);
        },
      );

    case 'hydrophobicity':
      return ramp('Hydrophobicity', {
        note: 'Kyte–Doolittle scale',
        colors: palette.ramps.hydrophobicity,
        values: valuesOf(parts, hydropathy),
        range: { low: -4.5, high: 4.5 },
        labels: ['Water-loving', 'Water-fearing'],
      });

    case 'b_factor': {
      const values = valuesOf(parts, Props.atom.B_iso_or_equiv);
      if (parts.every(({ atoms }) => isPredicted(atoms.structure.models[0]!))) {
        const [lowest, low, high, highest] = palette.confidence;
        const paint = keys(
          'Confidence (pLDDT)',
          [
            { label: 'Very high, over 90', color: highest },
            { label: 'High, 70 to 90', color: high },
            { label: 'Low, 50 to 70', color: low },
            { label: 'Very low, under 50', color: lowest },
          ],
          (location) => {
            const value = Props.atom.B_iso_or_equiv(location);
            return value > 90 ? 0 : value > 70 ? 1 : value > 50 ? 2 : 3;
          },
        );
        return { ...paint, complete: true };
      }
      return ramp('B-factor (Å²)', {
        note: 'Higher where atoms are less certain',
        colors: palette.ramps.b_factor,
        values,
        range: middleOf(values),
      });
    }

    case 'occupancy':
      return ramp('Occupancy', {
        note: 'How often an atom is there',
        colors: palette.ramps.occupancy,
        values: valuesOf(parts, Props.atom.occupancy),
        range: { low: 0, high: 1 },
      });

    case 'state': {
      const many = byModel(parts, ({ state, states }) => ({ state, states }));
      const most = Math.max(...parts.map(({ states }) => states));
      return ramp('State', {
        colors: palette.ramps.rainbow,
        values: valuesOf(parts, ({ unit }) => {
          const part = many.get(unit.model);
          return part && part.states > 1 ? part.state : NaN;
        }),
        range: { low: 1, high: most },
      });
    }

    case 'electrostatic':
      return ramp('Electrostatic potential', {
        note: 'Rough estimate, from charged groups only. kcal/(mol·e)',
        colors: palette.ramps.electrostatic,
        values: context.potentials ?? new Map(),
        range: { low: -10, high: 10 },
        middle: '0',
      });

    case 'deviation': {
      const values = context.deviations ?? new Map<Model, Float32Array>();
      const paint = ramp('Distance after aligning (Å)', {
        note: 'Between Cα atoms. Grey has no partner',
        colors: palette.ramps.b_factor,
        values,
        range: { low: 0, high: Math.max(LEAST_DEVIATION, Math.ceil(middleOf(values).high)) },
      });
      return {
        ...paint,
        color: (location) =>
          paint.color(location) ??
          (values.has(location.unit.model) && isPolymer(location) ? palette.charge.neutral : null),
      };
    }

    case 'spectrum': {
      const { property, minimum, maximum, byResidue, perChain } = coloring;
      const colors =
        typeof coloring.palette === 'string' ? palette.ramps[coloring.palette] : coloring.palette;
      const all =
        property === 'count' ? inOrder(parts, !!perChain) : valuesOf(parts, GETTERS[property]);
      const values = byResidue ? residueMeans(all) : all;
      const whole = extremesOf(values);
      const predicted = parts.some(({ atoms }) => isPredicted(atoms.structure.models[0]!));
      const paint = ramp(property === 'b' && predicted ? 'Confidence (pLDDT)' : TITLES[property], {
        colors,
        values,
        range: { low: minimum ?? whole.low, high: maximum ?? whole.high },
        ...(property === 'count'
          ? { labels: perChain ? endsOf(parts) : ['First atom', 'Last atom'] }
          : {}),
        ...(perChain ? { title: 'Along each chain' } : {}),
      });
      return typeof coloring.palette === 'string' ? paint : { ...paint, onLight: same };
    }
  }
}

/** In ångströms. Smaller differences than this are mostly within the error of an experiment. */
const LEAST_DEVIATION = 2;

const MOLECULES: readonly (readonly [MoleculeType, string])[] = [
  ['protein', 'Protein'],
  ['dna', 'DNA'],
  ['rna', 'RNA'],
  ['carbohydrate', 'Carbohydrate'],
  ['ligand', 'Ligand'],
  ['ion', 'Ion'],
  ['water', 'Water'],
];

const RESIDUES: readonly (readonly [ResidueType, string])[] = [
  ['aliphatic', 'Aliphatic'],
  ['aromatic', 'Aromatic'],
  ['polar', 'Polar, uncharged'],
  ['basic', 'Basic'],
  ['acidic', 'Acidic'],
  ['adenine', 'Adenine'],
  ['cytosine', 'Cytosine'],
  ['guanine', 'Guanine'],
  ['thymine', 'Thymine or uracil'],
];

const POLARITIES: readonly (readonly [Polarity, string])[] = [
  ['nonpolar', 'Nonpolar'],
  ['polar', 'Polar'],
  ['charged', 'Charged'],
];

const CHARGES: readonly (readonly [Charge, string])[] = [
  ['positive', 'Positive'],
  ['partial', 'Histidine, partly positive'],
  ['neutral', 'Neutral'],
  ['negative', 'Negative'],
];

const TITLES: Readonly<Record<SpectrumProperty, string>> = {
  count: 'Order in the file',
  resi: 'Residue number',
  b: 'B-factor (Å²)',
  q: 'Occupancy',
  x: 'x (Å)',
  y: 'y (Å)',
  z: 'z (Å)',
  hydrophobicity: 'Hydrophobicity (Kyte–Doolittle)',
};

const hydropathy = (location: Location) => aminoAcidAt(location)?.hydropathy ?? NaN;

const GETTERS: Readonly<Record<Exclude<SpectrumProperty, 'count'>, (l: Location) => number>> = {
  resi: Props.residue.auth_seq_id,
  b: Props.atom.B_iso_or_equiv,
  q: Props.atom.occupancy,
  x: Props.atom.x,
  y: Props.atom.y,
  z: Props.atom.z,
  hydrophobicity: hydropathy,
};

/** Whether colours follow what can differ between the states of an ensemble. */
export function followsState(coloring: Coloring): boolean {
  switch (coloring.kind) {
    case 'state':
    case 'ss':
    case 'b_factor':
    case 'occupancy':
    case 'electrostatic':
      return true;
    case 'spectrum':
      return ['b', 'q', 'x', 'y', 'z'].includes(coloring.property);
    default:
      return false;
  }
}

// ── Schemes with a colour for each kind of thing ───────────────────────────

interface Key {
  readonly label: string;
  readonly color: Rgb;
}

/** Which key an atom belongs to, or -1. */
type KeyAt = (location: Location) => number;

function keyed(
  coloring: Coloring,
  palette: MoleculePalette,
  { title, note, all, keyAt }: { title: string; note?: string; all: readonly Key[]; keyAt: KeyAt },
): Paint {
  return {
    coloring,
    onLight: palette.onLight,
    color: (location) => all[keyAt(location)]?.color ?? null,
    legend: {
      kind: 'keys',
      title,
      ...(note ? { note } : {}),
      keys: all,
    },
  };
}

function entities(parts: readonly Part[], inTurn: (i: number) => Rgb) {
  const all: Key[] = [];
  const starts = new Map<Model, number>();
  for (const { atoms } of parts) {
    const { model } = atoms.structure.units[0]!;
    if (starts.has(model)) continue;
    starts.set(model, all.length);
    const { data } = model.entities;
    for (let i = 0; i < data._rowCount; i++) {
      const name = data.pdbx_description.value(i).join(', ') || `Molecule ${data.id.value(i)}`;
      // Names of chemicals, such as “… IX containing Fe”, don't survive a change of case.
      const type = data.type.value(i);
      const label = type === 'water' ? 'Water' : type === 'polymer' ? sentenceCase(name) : name;
      all.push({ label, color: inTurn(i) });
    }
  }
  const keyAt = (location: Location) =>
    (starts.get(location.unit.model) ?? 0) + Props.entity.key(location);
  return { all, keyAt };
}

// ── Schemes that follow a number ───────────────────────────────────────────

interface RampDetails {
  readonly title: string;
  readonly note?: string;
  readonly colors: readonly Rgb[];
  readonly values: Values;
  readonly range: Range;
  /** Words for the ends, where numbers would say little. */
  readonly labels?: readonly [string, string];
  readonly middle?: string;
}

function ramped(
  coloring: Coloring,
  { palette, range: given }: Context,
  details: RampDetails,
): Paint {
  const { title, note, colors, values, middle } = details;
  const range = given ?? details.range;
  const span = range.high - range.low;
  const at = (value: number) => (span > 0 ? (value - range.low) / span : 0.5);
  const labels = details.labels ?? labelsOf(range, extremesOf(values));
  return {
    coloring,
    range,
    onLight: palette.onLight,
    color({ unit, element }) {
      const value = values.get(unit.model)?.[element] ?? NaN;
      return Number.isNaN(value) ? null : onRamp(colors, at(value));
    },
    legend: {
      kind: 'ramp',
      title,
      ...(note ? { note } : {}),
      // Enough steps to look right after each is changed for a light background.
      colors: Array.from({ length: 17 }, (_, i) => onRamp(colors, i / 16)),
      labels: middle ? [labels[0]!, middle, labels[1]!] : labels,
    },
  };
}

function labelsOf(range: Range, actual: Range): readonly [string, string] {
  const span = range.high - range.low;
  const digits = span >= 20 || Number.isInteger(range.low + range.high) ? 0 : span >= 2 ? 1 : 2;
  const text = (value: number) => value.toFixed(digits).replace(/^-(?=[0.]+$)/, '');
  const [low, high] = [text(range.low), text(range.high)];
  // The ends also stand for whatever lies beyond them.
  return [
    actual.low < range.low && text(actual.low) !== low ? `≤ ${low}` : low,
    actual.high > range.high && text(actual.high) !== high ? `≥ ${high}` : high,
  ].map((label) => label.replace('-', '−')) as unknown as readonly [string, string];
}

function valuesOf(parts: readonly Part[], get: (location: Location) => number): Values {
  const values = new Map<Model, Float32Array>();
  forEachAtom(parts, (location) => {
    tableFor(values, location.unit.model)[location.element] = get(location);
  });
  return values;
}

/** Atoms numbered in the order of the file or, per chain, by how far along they are. */
function inOrder(parts: readonly Part[], perChain: boolean): Values {
  const values = new Map<Model, Float32Array>();
  const groups = new Map<string, Map<ElementIndex, number>>();
  const models = new Map<string, Model>();
  forEachAtom(parts, (location, part) => {
    if (perChain && !isPolymer(location)) return;
    const key = perChain ? `${part.index}/${Props.chain.auth_asym_id(location)}` : `${part.index}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = new Map()));
    models.set(key, location.unit.model);
    group.set(location.element, Props.atom.sourceIndex(location));
  });
  let start = 0;
  for (const [key, group] of groups) {
    const table = tableFor(values, models.get(key)!);
    const sorted = [...group].sort(([, a], [, b]) => a - b);
    sorted.forEach(([atom], i) => {
      table[atom] = perChain ? i / Math.max(1, sorted.length - 1) : start + i;
    });
    start += sorted.length;
  }
  return values;
}

function tableFor(values: Map<Model, Float32Array>, model: Model): Float32Array {
  let table = values.get(model);
  if (!table) {
    table = new Float32Array(model.atomicHierarchy.atoms._rowCount).fill(NaN);
    values.set(model, table);
  }
  return table;
}

function residueMeans(values: Values): Values {
  return new Map(
    [...values].map(([model, table]) => {
      const means = table.slice();
      forEachResidue(model, (first, end) => {
        const known = table.subarray(first, end).filter((value) => !Number.isNaN(value));
        if (known.length === 0) return;
        const mean = known.reduce((sum, value) => sum + value, 0) / known.length;
        for (let atom = first; atom < end; atom++) {
          if (!Number.isNaN(table[atom]!)) means[atom] = mean;
        }
      });
      return [model, means];
    }),
  );
}

function extremesOf(values: Values): Range {
  let [low, high] = [Infinity, -Infinity];
  for (const table of values.values()) {
    for (const value of table) {
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  return low <= high ? { low, high } : { low: 0, high: 0 };
}

/** Without the most extreme atoms, which would leave little contrast for the others. */
function middleOf(values: Values): Range {
  const known = [...values.values()].map((table) => table.filter((v) => !Number.isNaN(v)));
  const sorted = new Float32Array(known.reduce((sum, { length }) => sum + length, 0));
  let start = 0;
  for (const table of known) {
    sorted.set(table, start);
    start += table.length;
  }
  sorted.sort();
  const at = (part: number) => sorted[Math.round(part * (sorted.length - 1))] ?? 0;
  return { low: at(0.02), high: at(0.98) };
}

/** What the ends of the chains are called. */
function endsOf(parts: readonly Part[]): readonly [string, string] {
  let [protein, nucleic] = [false, false];
  forEachAtom(parts, (location) => {
    protein ||= isPolymerProtein(location);
    nucleic ||= !protein && isPolymerNucleic(location);
  });
  if (protein && nucleic) return ['N or 5′ end', 'C or 3′ end'];
  return nucleic ? ['5′ end', '3′ end'] : ['N-terminus', 'C-terminus'];
}

// ── Helpers ────────────────────────────────────────────────────────────────

function forEachAtom(
  parts: readonly Part[],
  visit: (location: Location, part: Part) => void,
): void {
  for (const part of parts) {
    Atoms.forEachLocation(part.atoms, (location) => {
      if (Unit.isAtomic(location.unit)) visit(location, part);
    });
  }
}

function byModel<T>(
  parts: readonly Part[],
  get: (part: Part, index: number) => T,
): ReadonlyMap<Model, T> {
  return new Map(
    parts.flatMap((part, i) =>
      part.atoms.structure.models.map((model) => [model, get(part, i)] as const),
    ),
  );
}
