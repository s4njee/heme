import type {
  AppearanceLayer,
  Coloring,
  DensitySummary,
  InteractionSummary,
  MeasurementSummary,
  ObjectSummary,
  Origin,
  Representation,
  SpectrumProperty,
} from '../engine';
import { toHex } from '../engine/color';
import { levelText, MAP_NAMES } from '../engine/density';
import { INTERACTION_NAMES } from '../engine/interactions';
import { NAMED_COLORS } from '../commands/colors';

interface Figure {
  readonly objects: readonly {
    readonly object: ObjectSummary;
    readonly origin: Origin;
    readonly layers: readonly AppearanceLayer[];
  }[];
  readonly interactions: readonly InteractionSummary[];
  readonly densities?: readonly DensitySummary[];
  readonly measurements: readonly MeasurementSummary[];
  /** Whether there are lines of the electric field. */
  readonly field?: boolean;
  /** Whether channels and pockets are filled with mist. */
  readonly hollows?: boolean;
}

const SHAPES: Readonly<Record<Representation, string>> = {
  cartoon: 'as a cartoon',
  ribbon: 'as a ribbon',
  sticks: 'as sticks',
  ball_and_stick: 'as balls and sticks',
  lines: 'as lines',
  spheres: 'as spheres',
  nb_spheres: 'as small spheres',
  surface: 'as a surface',
  mesh: 'as a mesh',
  dots: 'as dots',
  labels: 'with labels',
};

const SCHEMES: Readonly<Record<Exclude<Coloring['kind'], 'uniform' | 'spectrum'>, string>> = {
  chain: 'by chain',
  domain: 'by domain',
  entity: 'by molecule',
  molecule: 'by kind of molecule',
  object: 'by structure',
  copy: 'by copy in the biological assembly',
  state: 'by model of the ensemble',
  residue_type: 'by type of residue',
  polarity: 'by polarity',
  charge: 'by charge at pH 7',
  hydrophobicity: 'by hydrophobicity (Kyte–Doolittle scale)',
  b_factor: 'by B-factor',
  occupancy: 'by occupancy',
  electrostatic: 'by estimated electrostatic potential',
  deviation: 'by distance from the aligned structure',
  element: 'by element',
  ss: 'by secondary structure',
};

const PROPERTIES: Readonly<Record<SpectrumProperty, string>> = {
  count: 'from the first residue to the last',
  resi: 'by residue number',
  b: 'by B-factor',
  q: 'by occupancy',
  x: 'by position along x',
  y: 'by position along y',
  z: 'by position along z',
  hydrophobicity: 'by hydrophobicity (Kyte–Doolittle scale)',
};

/** The legend of a figure, in the words that journals use. */
export function captionOf({
  objects,
  interactions,
  densities = [],
  measurements,
  field,
  hollows,
}: Figure): string {
  const several = objects.length > 1;
  const sentences = [
    ...objects.map(({ object, origin }) => `${nameOf(object, origin)}.`),
    ...objects.flatMap(({ object, origin, layers }) => {
      const drawn = layers.map((layer) => describe(layer, object)).filter(Boolean);
      if (drawn.length === 0) return [];
      const text = list(
        drawn.map((one, i) =>
          i === 0 ? one.replace(SHOWN, ' $1 shown ') : one.replace(SHOWN, ' '),
        ),
      );
      return [several ? `In ${origin.pdb || object.name}, ${text}.` : `${capital(text)}.`];
    }),
  ];
  const kinds = new Set(
    interactions
      .filter(({ enabled }) => enabled)
      .flatMap(({ kinds }) => kinds.filter(({ shown, count }) => shown && count > 0))
      .map(({ kind }) =>
        INTERACTION_NAMES[kind].replace(/^[A-Z](?=[a-z])/, (a) => a.toLowerCase()),
      ),
  );
  if (kinds.size > 0) sentences.push(`Dashed lines show ${list([...kinds])}.`);
  sentences.push(...densities.filter(({ enabled }) => enabled).map(describeDensity));
  const measured = new Set(measurements.filter(({ enabled }) => enabled).map(({ kind }) => kind));
  const units = [
    measured.has('distance') && 'distances are in ångströms',
    (measured.has('angle') || measured.has('dihedral')) && 'angles are in degrees',
  ].filter((unit) => unit !== false);
  if (units.length > 0) sentences.push(`${capital(list(units))}.`);
  if (field) {
    sentences.push(
      'Glowing lines follow the electric field from positive (blue) to negative (red) charges, estimated by Coulomb’s law from groups that are charged at pH 7.',
    );
  }
  if (hollows) {
    sentences.push(
      'Glowing mist fills the channels, pockets and cavities that water fits into, coloured by width from narrow (orange) to wide (blue).',
    );
  }
  sentences.push('Drawn with Heme and Mol* (Sehnal et al., 2021).');
  return sentences.join(' ');
}

function describeDensity(one: DensitySummary): string {
  const { map, entry, radius, style } = one;
  const level = levelText(one);
  const near = radius === null ? '' : `, within ${Number(radius.toFixed(1))} Å of the chosen atoms`;
  if (map === 'em') {
    return `The ${style} shows the cryo-EM map ${entry.toUpperCase()} at a level of ${level}${near}.`;
  }
  if (map === '2fo-fc') {
    return `The ${style} shows the ${MAP_NAMES[map]} electron density of ${entry.toUpperCase()}, ${style === 'mist' ? 'above' : 'contoured at'} ${level}${near}.`;
  }
  return `The ${MAP_NAMES[map]} difference map of ${entry.toUpperCase()} is contoured at +${level} (green) and −${level} (red)${near}.`;
}

const SMOOTH: ReadonlySet<Representation> = new Set(['cartoon', 'ribbon']);

/** Marks where “is shown” goes: only the first part of a sentence says it. */
const SHOWN = / \[(is|are)\] /;

function nameOf({ name, title, experiment, predicted }: ObjectSummary, { pdb }: Origin): string {
  const how =
    !predicted && experiment
      ? [
          experiment.method,
          experiment.resolution && `${experiment.resolution.toFixed(2).replace(/0$/, '')} Å`,
        ]
      : [];
  const about = [pdb && `PDB ${pdb}`, ...how].filter(Boolean).join(', ');
  const called = (title || name).replace(/\.$/, '');
  return about ? `${called} (${about})` : called;
}

function describe(layer: AppearanceLayer, object: ObjectSummary): string {
  const { polymer, residues, ligands, waters, colorings, representation } = layer;
  const chains = polymerOf(object);
  const what = [
    ...(polymer === 'all' ? [`the ${chains}`] : []),
    ...(polymer === 'some'
      ? residues.length > 0
        ? residues.map(short)
        : [`part of the ${chains}`]
      : []),
    ...(ligands.length > 4 ? ['ligands and ions'] : ligands),
    ...(waters ? ['water'] : []),
  ];
  if (what.length === 0) return '';
  // Elements tell the atoms of side chains apart, which these don't show.
  const plain = SMOOTH.has(representation) && colorings.some(({ kind }) => kind !== 'element');
  const seen = plain ? colorings.filter(({ kind }) => kind !== 'element') : colorings;
  const colors = [...new Set(seen.slice(0, 2).map((one) => colorOf(one, object.predicted)))];
  const many = what.length > 1;
  const colored = colors.length > 0 ? ` coloured ${list(colors)}` : '';
  return `${list(what)} [${many ? 'are' : 'is'}] ${SHAPES[representation]}${colored}`;
}

/** Such as “protein” or “protein and DNA”. */
function polymerOf({ parts }: ObjectSummary): string {
  const labels = parts
    .flatMap((chain) => chain.parts)
    .filter(({ kind }) => kind === 'polymer')
    .map(({ label }) => (/^(DNA|RNA)/.test(label) ? label : label.toLowerCase()));
  return list([...new Set(labels)]) || 'molecule';
}

function colorOf(coloring: Coloring, predicted: boolean): string {
  switch (coloring.kind) {
    case 'uniform': {
      const named = Object.entries(NAMED_COLORS).find(([, value]) => value === coloring.color);
      return named?.[0] ?? toHex(coloring.color);
    }
    case 'spectrum':
      return PROPERTIES[coloring.property];
    case 'b_factor':
      return predicted ? 'by confidence (pLDDT)' : SCHEMES.b_factor;
    default:
      return SCHEMES[coloring.kind];
  }
}

/** `HIS 87` as journals write it. */
const short = (residue: string) =>
  residue.replace(/^([A-Z])([A-Z]{2}) /, (_, first, rest) => first + rest.toLowerCase());

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function list(words: readonly string[]): string {
  if (words.length < 3) return words.join(' and ');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}
