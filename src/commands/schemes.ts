import type { Coloring } from '../engine';

interface Scheme {
  readonly label: string;
  readonly summary: string;
  readonly coloring: Coloring;
}

/** What `color by` understands, in the order of the Colour menu. */
export const SCHEMES = {
  chain: {
    label: 'Chain',
    summary: 'a colour for each chain',
    coloring: { kind: 'chain' },
  },
  entity: {
    label: 'Molecule',
    summary: 'a colour for each different molecule, so identical chains match',
    coloring: { kind: 'entity' },
  },
  molecule: {
    label: 'Kind of molecule',
    summary: 'protein, DNA, RNA, sugars, ligands, ions and water',
    coloring: { kind: 'molecule' },
  },
  object: {
    label: 'Object',
    summary: 'a colour for each file that is open',
    coloring: { kind: 'object' },
  },
  copy: {
    label: 'Copy',
    summary: 'a colour for each copy in a biological assembly',
    coloring: { kind: 'copy' },
  },
  state: {
    label: 'State',
    summary: 'from the first model of an NMR ensemble to the last',
    coloring: { kind: 'state' },
  },
  rainbow: {
    label: 'Rainbow',
    summary: 'along each chain, from blue at the N-terminus to red at the C-terminus',
    coloring: {
      kind: 'spectrum',
      property: 'count',
      palette: 'rainbow',
      byResidue: true,
      perChain: true,
    },
  },
  ss: {
    label: 'Secondary structure',
    summary: 'helices, strands and loops',
    coloring: { kind: 'ss' },
  },
  domain: {
    label: 'Domain',
    summary: 'compact parts of each chain, which Heme estimates',
    coloring: { kind: 'domain' },
  },
  element: {
    label: 'Element',
    summary: 'carbon, nitrogen, oxygen and so on',
    coloring: { kind: 'element', keepCarbons: false },
  },
  residue_type: {
    label: 'Type of residue',
    summary: 'aliphatic, aromatic, polar, basic or acidic; each base of DNA and RNA',
    coloring: { kind: 'residue_type' },
  },
  polarity: {
    label: 'Polarity',
    summary: 'nonpolar, polar or charged side chains',
    coloring: { kind: 'polarity' },
  },
  charge: {
    label: 'Charge',
    summary: 'side chains and phosphates that are charged at pH 7',
    coloring: { kind: 'charge' },
  },
  hydrophobicity: {
    label: 'Hydrophobicity',
    summary: 'the Kyte–Doolittle scale',
    coloring: { kind: 'hydrophobicity' },
  },
  electrostatic: {
    label: 'Electrostatics',
    summary: 'a rough estimate of the potential around the molecule, best on a surface',
    coloring: { kind: 'electrostatic' },
  },
  b_factor: {
    label: 'B-factor',
    summary: 'how certain each position is; in predicted models, the confidence (pLDDT)',
    coloring: { kind: 'b_factor' },
  },
  occupancy: {
    label: 'Occupancy',
    summary: 'how often an atom is where the file has it',
    coloring: { kind: 'occupancy' },
  },
  deviation: {
    label: 'Distance after aligning',
    summary: 'how far each residue is from its partner in the structure it was aligned with',
    coloring: { kind: 'deviation' },
  },
} as const satisfies Record<string, Scheme>;

export type SchemeName = keyof typeof SCHEMES;
export const SCHEME_NAMES = Object.keys(SCHEMES) as SchemeName[];

/** Other words for some of them. */
export const SCHEME_ALIASES: Readonly<Record<string, SchemeName>> = {
  b: 'b_factor',
  plddt: 'b_factor',
  confidence: 'b_factor',
  q: 'occupancy',
  secondary_structure: 'ss',
  atomic: 'element',
  type: 'residue_type',
  electrostatics: 'electrostatic',
  rmsd: 'deviation',
};

/** PyMOL's `util.cba…`: by element, with carbons in the colour that the last letter stands for. */
export const CARBON_COMMANDS = {
  'util.cbag': 'carbon',
  'util.cbac': 'cyan',
  'util.cbam': 'lightmagenta',
  'util.cbay': 'yellow',
  'util.cbas': 'salmon',
  'util.cbaw': 'hydrogen',
  'util.cbab': 'slate',
  'util.cbao': 'brightorange',
  'util.cbap': 'purple',
  'util.cbak': 'pink',
} as const;
export type CarbonCommand = keyof typeof CARBON_COMMANDS;
