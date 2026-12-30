/**
 * The engine boundary (plan D4, E0-S13).
 *
 * Everything the app knows about structures and rendering goes through these types. They are
 * Heme's own: no Mol* type may appear here, so v2 can swap the renderer without touching the UI,
 * the commands or saved sessions.
 */

import type { Art } from './gpu/drawable';

export { ARTS, type Art } from './gpu/drawable';

/** One atom: the object's name, the model (0-based), and the atom's index in that model. */
export interface AtomRef {
  readonly object: string;
  readonly model: number;
  readonly atom: number;
}

/** What to say about an atom under the pointer. `atomName` is empty when a residue was hit. */
export interface AtomInfo extends AtomRef {
  readonly kind: 'polymer' | 'ligand' | 'ion' | 'water';
  /** Which copy of the file's atoms in an assembly, from 1. Null when there is only one. */
  readonly copy: number | null;
  readonly chain: string;
  readonly residueName: string;
  /** Author numbering with any insertion code, as papers and PyMOL write it. */
  readonly residueNumber: string;
  readonly atomName: string;
  readonly element: string;
  /** The alternate location that this atom is in, or empty. */
  readonly alternate: string;
  /** Every alternate location that its residue was seen in. */
  readonly alternates: readonly string[];
}

/** Named as in PyMOL, which has no ball_and_stick. Labels show only what `label` has written. */
export const REPRESENTATIONS = [
  'cartoon',
  'ribbon',
  'sticks',
  'ball_and_stick',
  'lines',
  'spheres',
  'nb_spheres',
  'surface',
  'mesh',
  'dots',
  'labels',
] as const;
export type Representation = (typeof REPRESENTATIONS)[number];

export const CARTOON_STYLES = ['automatic', 'tube', 'putty'] as const;
export type CartoonStyle = (typeof CARTOON_STYLES)[number];

export const HELIX_STYLES = ['plain', 'fancy', 'cylinders'] as const;
export type HelixStyle = (typeof HELIX_STYLES)[number];

export const BASE_STYLES = ['rings', 'blocks'] as const;
export type BaseStyle = (typeof BASE_STYLES)[number];

/**
 * What a surface shows: where solvent can't get (excluded), where the middle of a solvent molecule
 * can (accessible), or a smooth blob around the atoms (gaussian).
 */
export const SURFACE_SHAPES = ['excluded', 'accessible', 'gaussian'] as const;
export type SurfaceShape = (typeof SURFACE_SHAPES)[number];

export const HYDROGENS = ['all', 'polar', 'none'] as const;
export type Hydrogens = (typeof HYDROGENS)[number];

/** How the representations of one object look. Transparency goes from 0 to 1. */
export interface DrawingOptions {
  readonly cartoonStyle: CartoonStyle;
  readonly helices: HelixStyle;
  /** Of cartoons that are tubes, in ångströms. */
  readonly tubeRadius: number;
  /** Of nucleic acids. */
  readonly bases: BaseStyle;
  readonly cartoonTransparency: number;
  /** In ångströms. */
  readonly stickRadius: number;
  readonly stickTransparency: number;
  /** Draw double bonds as two sticks or lines, and aromatic rings with dashes. */
  readonly bondOrders: boolean;
  /** In pixels, more or less. */
  readonly lineWidth: number;
  /** As a fraction of the van der Waals radius. */
  readonly sphereScale: number;
  readonly sphereTransparency: number;
  /** Of single atoms, as a fraction of 1 Å. */
  readonly smallSphereScale: number;
  readonly surfaceShape: SurfaceShape;
  /** In ångströms. */
  readonly solventRadius: number;
  readonly surfaceTransparency: number;
  /** Draw the inside of ribbons and surfaces too, where they are cut open. */
  readonly twoSided: boolean;
  /** 1 is the usual size. */
  readonly labelScale: number;
  /** Null for the one that can be read best. */
  readonly labelColor: Rgb | null;
  readonly labelOutline: Rgb | 'none' | null;
  /** Of a box behind the text, if there is one. */
  readonly labelBackground: Rgb | null;
  readonly hydrogens: Hydrogens;
  /** The alternate location to draw, where there is a choice, or `all`. */
  readonly alternate: string;
}

export const DEFAULT_DRAWING: DrawingOptions = {
  cartoonStyle: 'automatic',
  helices: 'plain',
  tubeRadius: 0.4,
  bases: 'rings',
  cartoonTransparency: 0,
  stickRadius: 0.2,
  stickTransparency: 0,
  bondOrders: true,
  lineWidth: 2,
  sphereScale: 1,
  sphereTransparency: 0,
  smallSphereScale: 0.3,
  surfaceShape: 'excluded',
  solventRadius: 1.4,
  surfaceTransparency: 0,
  twoSided: false,
  labelScale: 1,
  labelColor: null,
  labelOutline: null,
  labelBackground: null,
  hydrogens: 'all',
  alternate: 'all',
};

/** 0xRRGGBB. */
export type Rgb = number;

/**
 * What atoms can be coloured by. Each leaves atoms alone that it says nothing about, such as
 * ligands when colouring by hydrophobicity.
 */
export const COLOR_SCHEMES = [
  'chain',
  /** Compact parts of a chain, estimated from which residues touch. */
  'domain',
  /** Each different molecule in the file; identical chains look the same. */
  'entity',
  /** Protein, DNA, ligand, water and so on. */
  'molecule',
  'object',
  /** Of the asymmetric unit, in an assembly. */
  'copy',
  'state',
  'residue_type',
  'polarity',
  /** Of side chains and phosphates at pH 7. */
  'charge',
  'hydrophobicity',
  /** In predicted models, the confidence, which the same column of the file holds. */
  'b_factor',
  'occupancy',
  'electrostatic',
  /** How far residues are from those that `superpose` paired them with. */
  'deviation',
] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

/** What a spectrum can follow. `count` is the order of the atoms in the file. */
export const SPECTRUM_PROPERTIES = [
  'count',
  'resi',
  'b',
  'q',
  'x',
  'y',
  'z',
  'hydrophobicity',
] as const;
export type SpectrumProperty = (typeof SPECTRUM_PROPERTIES)[number];

/** Names of ramps that the app tunes to its background. */
export const RAMPS = ['rainbow', 'rainbow_rev', 'viridis', 'magma'] as const;
export type RampName = (typeof RAMPS)[number];

export type Coloring =
  | { readonly kind: 'uniform'; readonly color: Rgb }
  | { readonly kind: ColorScheme }
  /** By element. `keepCarbons` leaves carbons as they are; `carbon` gives them this colour. */
  | { readonly kind: 'element'; readonly keepCarbons: boolean; readonly carbon?: Rgb }
  /** By secondary structure, with colours other than the usual ones for some of it. */
  | {
      readonly kind: 'ss';
      readonly colors?: Partial<Readonly<Record<'helix' | 'strand' | 'loop', Rgb>>>;
    }
  | {
      readonly kind: 'spectrum';
      readonly property: SpectrumProperty;
      /** A tuned ramp, or colours to blend. */
      readonly palette: RampName | readonly Rgb[];
      /** The values that get the first and the last colour; the extremes if left out. */
      readonly minimum?: number;
      readonly maximum?: number;
      /** One colour for each residue, by its mean. */
      readonly byResidue?: boolean;
      /** Start again with each chain of a polymer, and leave everything else alone. */
      readonly perChain?: boolean;
    };

/** Molecular colours, supplied by the app so that they can be tuned to its background. */
export interface MoleculePalette {
  readonly chains: readonly Rgb[];
  /** By upper-case element symbol. */
  readonly elements: Readonly<Record<string, Rgb>>;
  readonly otherElement: Rgb;
  /** Carbons of ligands, so they stand apart from the chain around them. */
  readonly ligandCarbon: Rgb;
  readonly secondary: Readonly<Record<'helix' | 'strand' | 'loop', Rgb>>;
  readonly molecules: Readonly<Record<MoleculeType, Rgb>>;
  readonly residues: Readonly<Record<ResidueType, Rgb>>;
  readonly polarity: Readonly<Record<Polarity, Rgb>>;
  readonly charge: Readonly<Record<Charge, Rgb>>;
  readonly interactions: Readonly<Record<InteractionKind, Rgb>>;
  /** Where there are electrons, where the model lacks them, and where it has too many. */
  readonly density: Readonly<Record<'map' | 'missing' | 'surplus', Rgb>>;
  /** From very low to very high, as in the AlphaFold database. */
  readonly confidence: readonly [Rgb, Rgb, Rgb, Rgb];
  readonly ramps: Readonly<
    Record<
      RampName | 'b_factor' | 'hydrophobicity' | 'occupancy' | 'electrostatic' | 'hollows',
      readonly Rgb[]
    >
  >;
  /** What to use instead of one of these colours, or a blend of them, on a light background. */
  onLight(color: Rgb): Rgb;
}

export type MoleculeType = 'protein' | 'dna' | 'rna' | 'carbohydrate' | 'ligand' | 'ion' | 'water';
export type ResidueType =
  | 'aliphatic'
  | 'aromatic'
  | 'polar'
  | 'basic'
  | 'acidic'
  | 'adenine'
  | 'cytosine'
  | 'guanine'
  | 'thymine';
export type Polarity = 'nonpolar' | 'polar' | 'charged';
export type Charge = 'positive' | 'partial' | 'neutral' | 'negative';

/** What the colours of a data-driven scheme mean, in the colours for the current background. */
export type Legend =
  | {
      readonly kind: 'ramp';
      readonly title: string;
      /** A caveat, such as that values are approximate. */
      readonly note?: string;
      readonly colors: readonly Rgb[];
      /** At the first colour, in the middle where that helps, and at the last. */
      readonly labels: readonly string[];
    }
  | {
      readonly kind: 'keys';
      readonly title: string;
      readonly note?: string;
      readonly keys: readonly { readonly label: string; readonly color: Rgb }[];
    };

export type StructureFormat = 'bcif' | 'mmcif' | 'pdb' | 'sdf' | 'mol' | 'mol2';

export interface StructureSource {
  readonly data: Uint8Array<ArrayBuffer>;
  readonly format: StructureFormat;
  /** Better than the one in the file, if there is one. */
  readonly title?: string;
}

/** A biological assembly: the molecule as it is thought to work in the cell. */
export interface AssemblySummary {
  readonly id: string;
  /** The file's word for it, such as “tetrameric”. Can be empty. */
  readonly form: string;
}

/** What a chain is made of: its protein or nucleic acid, each kind of ligand or ion, and water. */
export interface PartSummary {
  readonly kind: 'polymer' | 'ligand' | 'ion' | 'water';
  /** Such as “Protein”, “HEM” or “Water”. */
  readonly label: string;
  /** How many residues, or molecules of a ligand. Copies in an assembly count once. */
  readonly residues: number;
  /** What selects it within the object. */
  readonly selection: string;
  /** Whether any of it is drawn. */
  readonly shown: boolean;
}

export interface ChainSummary {
  readonly id: string;
  readonly selection: string;
  readonly parts: readonly PartSummary[];
}

export interface Experiment {
  /** A short name, such as “X-ray”. */
  readonly method: string;
  /** In ångströms; null for methods without one, such as NMR. */
  readonly resolution: number | null;
}

export interface ObjectSummary {
  /** Unique; also what commands and selections call the object. */
  readonly name: string;
  readonly title: string;
  readonly enabled: boolean;
  readonly atoms: number;
  readonly residues: number;
  /** Author chain ids of the polymers, in file order. */
  readonly chains: readonly string[];
  /** Counts every copy that an assembly makes, so it can be more than `chains`. */
  readonly chainCount: number;
  /** Component ids of ligands and ions, without repeats. */
  readonly ligands: readonly string[];
  readonly waters: number;
  /** How many models the file has, as NMR ensembles do. PyMOL calls them states. */
  readonly states: number;
  /** The one on display, counting from 1. */
  readonly state: number;
  /** Only those that differ from the asymmetric unit, which is what the file lists. */
  readonly assemblies: readonly AssemblySummary[];
  /** The id of the one on display; null for the asymmetric unit. */
  readonly assembly: string | null;
  /** Representations currently covering at least part of the polymer. */
  readonly polymerRepresentations: readonly Representation[];
  /** Whether the box that repeats to build the crystal is drawn; null if there is none. */
  readonly unitCell: boolean | null;
  readonly drawing: DrawingOptions;
  /** Whether the file lists any hydrogens. Crystal structures rarely do. */
  readonly hydrogens: boolean;
  /** The alternate locations in the file, such as A and B, and how many residues have them. */
  readonly alternates: readonly string[];
  readonly alternateResidues: number;
  /** Predicted by a program such as AlphaFold, rather than seen in an experiment. */
  readonly predicted: boolean;
  /** For the data-driven colours of what is drawn. */
  readonly legends: readonly Legend[];
  /** Everything in the object, chain by chain. */
  readonly parts: readonly ChainSummary[];
  /** How the structure was found, if the file says so. */
  readonly experiment: Experiment | null;
  /** How often an assembly repeats what the file lists. Left out when it doesn't. */
  readonly copies?: number;
  /** The group it is in. The members of a group are always next to each other. */
  readonly group: string | null;
  /** All states are drawn at the same time, on top of each other. */
  readonly allStates: boolean;
  /** Its states are on the way from one structure to another, whose names these are. */
  readonly between?: readonly [from: string, to: string];
  /** Goes back and forth between them. */
  readonly moving?: boolean;
  /** Where it stays between two states, counting from 1. */
  readonly place?: number;
}

/** One place in the sequence of a chain, or a ligand or ion that goes with it. */
export interface SequenceResidue {
  /**
   * The one-letter code; of a modified residue, that of what it was made from. X for others and a
   * dash where nothing is known. Empty for ligands and ions.
   */
  readonly code: string;
  /** The component id, such as HIS, DA or HEM. */
  readonly name: string;
  /** Author numbering with any insertion code. */
  readonly number: string;
  /** Residues that are missing were in the experiment, but couldn't be seen in it. */
  readonly kind: 'residue' | 'modified' | 'missing' | 'ligand' | 'ion';
  /** What a modified residue was made from, if that is known. */
  readonly parent?: string;
  /** Its atoms are those from `start` up to `end` of the object's model; -1 if it has none. */
  readonly start: number;
  readonly end: number;
}

/** The sequence of a chain. Copies of it in an assembly are listed once. */
export interface SequenceChain {
  readonly id: string;
  /** Null if there are only ligands and ions. */
  readonly type: 'protein' | 'dna' | 'rna' | null;
  /** The file's name for the molecule. Can be empty. */
  readonly description: string;
  /** How many of `residues` are the polymer's. Ligands and ions follow; waters are left out. */
  readonly polymer: number;
  readonly residues: readonly SequenceResidue[];
}

/** What changes about a sequence while its structure stays the same, residue by residue. */
export interface SequenceLook {
  /** As drawn on a dark background. */
  readonly colors: Uint32Array;
  /** 1 where any atom, of any copy, is in the active selection. */
  readonly selected: Uint8Array;
  /**
   * One letter for each residue of the polymer: H for helix, S for strand, L for loop, a dash where
   * residues are missing and a space where it doesn't apply.
   */
  readonly secondary: string;
}

/** What a label or `iterate` can say about an atom, by PyMOL's names. */
export const LABEL_PROPERTIES = [
  'name',
  'elem',
  'resn',
  'resi',
  'chain',
  'segi',
  'alt',
  'ss',
  'b',
  'q',
  'model',
  'index',
  'type',
  'x',
  'y',
  'z',
] as const;
export type LabelProperty = (typeof LABEL_PROPERTIES)[number];
export type LabelPart = { readonly property: LabelProperty } | { readonly text: string };

export type Vec3 = readonly [number, number, number];

export interface CameraView {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly radius: number;
  /** Null to cut nothing away. */
  readonly clipping: { readonly near: number; readonly far: number } | null;
}

/** The scene as it was at some time. Only the engine that made it knows what is inside. */
export interface Snapshot {
  readonly kind: 'snapshot';
}

export const MEASUREMENT_KINDS = ['distance', 'angle', 'dihedral'] as const;
export type MeasurementKind = (typeof MEASUREMENT_KINDS)[number];

/** Dashed lines between atoms, with their length or the angle between them. */
export interface MeasurementSummary {
  readonly name: string;
  readonly kind: MeasurementKind;
  readonly enabled: boolean;
  /** In ångströms or degrees: one for each pair of atoms, or for the angle. */
  readonly values: readonly number[];
  readonly dashes: DashOptions;
}

/** How measurements look. Lengths are in ångströms. */
export interface DashOptions {
  readonly color: Rgb;
  /** Of each dash, and of the gap after it. */
  readonly length: number;
  readonly radius: number;
  /** Whether the values are written next to them. */
  readonly labels: boolean;
}

/**
 * What to measure between: single atoms, those that can form hydrogen bonds, or the middle of each
 * selection, with every atom counting the same or by its mass.
 */
export const MEASURE_MODES = ['atoms', 'polar', 'centers', 'mass'] as const;
export type MeasureMode = (typeof MEASURE_MODES)[number];

/** One end of a distance or a corner of an angle: an atom, or the middle of several. */
export interface MeasuredPoint {
  /** What several atoms don’t have in common is empty. */
  readonly object: string;
  /** Of an assembly; empty when there is only one. */
  readonly copy: string;
  readonly chain: string;
  readonly residueName: string;
  readonly residueNumber: string;
  readonly atomName: string;
  readonly atoms: number;
}

/** One value of a measurement, and what it is between. */
export interface MeasuredValue {
  readonly name: string;
  readonly kind: MeasurementKind;
  readonly points: readonly MeasuredPoint[];
  /** In ångströms or degrees. */
  readonly value: number;
}

/** What holds molecules together without covalent bonds. */
export const CONTACT_KINDS = [
  'hbond',
  'salt_bridge',
  'pi_stacking',
  'cation_pi',
  'hydrophobic',
  'metal',
  'halogen',
] as const;
/**
 * Hydrogen bonds between the backbones of proteins, by how far apart in the sequence they are: four
 * residues in an α-helix, three in a turn or 3₁₀ helix, five in a π-helix, and more in sheets.
 */
export const BACKBONE_KINDS = ['helix_bond', 'turn_bond', 'pi_bond', 'ladder_bond'] as const;
export const INTERACTION_KINDS = [...CONTACT_KINDS, ...BACKBONE_KINDS] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];
export type BackboneKind = (typeof BACKBONE_KINDS)[number];
export type InteractionKind = (typeof INTERACTION_KINDS)[number];

/** Interactions that were found together, drawn as dashed lines with a colour for each kind. */
export interface InteractionSummary {
  readonly name: string;
  readonly enabled: boolean;
  /** Those that were looked for, also if there are none. */
  readonly kinds: readonly {
    readonly kind: InteractionKind;
    readonly count: number;
    readonly shown: boolean;
    /** On the current background. */
    readonly color: Rgb;
  }[];
}

/** 2Fo–Fc shows where the electrons are; Fo–Fc shows where the model and the data disagree. */
export type MapKind = '2fo-fc' | 'fo-fc' | 'em';
export const DENSITY_STYLES = ['mesh', 'surface', 'mist'] as const;
export type DensityStyle = (typeof DENSITY_STYLES)[number];

/** A map from the experiment, drawn around some atoms or as a whole (Epic 14). */
export interface DensitySummary {
  readonly name: string;
  readonly enabled: boolean;
  /** The structure that it belongs to. */
  readonly object: string;
  readonly map: MapKind;
  /** Where it comes from: a PDB ID, or an EMDB one such as emd-11638. */
  readonly entry: string;
  /** In σ for X-ray maps, and in the map's own units for cryo-EM. */
  readonly level: number;
  /** Where to start: what crystallographers use, or what the map's authors recommend. */
  readonly usualLevel: number;
  readonly levels: { readonly low: number; readonly high: number; readonly step: number };
  /** How far from the atoms it is drawn, in ångströms. Null when all of it is. */
  readonly radius: number | null;
  readonly style: DensityStyle;
  /** It was downloaded at less than its full detail, so it says little about single atoms. */
  readonly coarse: boolean;
  /** On the current background. The second is for what lies below −level. */
  readonly colors: readonly Rgb[];
}

/** Where to look for a map. */
export interface DensitySite {
  readonly object: string;
  /** The PDB ID that its file gives. */
  readonly entry: string;
  /** Around the atoms, in the coordinates of the file. */
  readonly box: { readonly low: Vec3; readonly high: Vec3 };
  /** Whether that is all of the object. */
  readonly whole: boolean;
}

export interface DensityRequest {
  /** The difference map of a crystal gets this name with `_diff` after it. */
  readonly name: string;
  readonly selection: string;
  readonly entry: string;
  /** What a density server answered. */
  readonly data: Uint8Array<ArrayBuffer>;
  /** What the authors of a cryo-EM map recommend. */
  readonly usualLevel: number | null;
  readonly level?: number;
  /** Null draws everything that was downloaded. */
  readonly radius: number | null;
  readonly style: DensityStyle;
}

export interface DensityChange {
  readonly level?: number;
  readonly radius?: number;
  readonly style?: DensityStyle;
}

/** A residue, ligand, ion or water of an object. */
export interface ResidueRef {
  readonly object: string;
  /** Which copy in an assembly, from 1. Null when there is only one. */
  readonly copy: number | null;
  readonly chain: string;
  readonly residueName: string;
  readonly residueNumber: string;
  /** Its first atom in the object's model, for `point`. */
  readonly atom: number;
}

export interface InteractionEnd extends ResidueRef {
  /** One atom, or those of a ring or charged group whose middle counts. */
  readonly atomNames: readonly string[];
}

export interface Interaction {
  /** Of the set that it is in. */
  readonly name: string;
  readonly kind: InteractionKind;
  readonly from: InteractionEnd;
  readonly to: InteractionEnd;
  /** In ångströms. */
  readonly distance: number;
}

/** What to look at closely, with everything else dimmed. */
export type FocusTarget =
  | { readonly kind: 'ligand'; readonly selection: string }
  /** Where two parts of the scene touch. */
  | { readonly kind: 'interface'; readonly selections: readonly [string, string] };

/** A residue around a ligand or at an interface. */
export interface FocusResidue extends ResidueRef {
  /** From its closest atom to the other side, in ångströms. */
  readonly distance: number;
  readonly kinds: readonly InteractionKind[];
  /** Which side of an interface it is on; 0 around a ligand. */
  readonly side: 0 | 1;
  /** How much of it the other side covers, in Å². Only at an interface. */
  readonly buried: number;
}

export interface FocusSummary {
  readonly kind: FocusTarget['kind'];
  /** Such as “HEM 142, chain A”, or both sides of an interface. */
  readonly titles: readonly string[];
  /** What selects them. */
  readonly selections: readonly string[];
  readonly residues: readonly FocusResidue[];
  readonly interactions: readonly Interaction[];
  /** What solvent could reach of both sides, and can't now, in Å². Null around a ligand. */
  readonly buried: number | null;
}

/** A molecule laid flat, as it would be drawn on paper. */
export interface FlatDrawing {
  readonly atoms: readonly {
    readonly name: string;
    /** As it is written, such as Cl. */
    readonly element: string;
    readonly charge: number;
    readonly hydrogens: number;
    /** On paper, with bonds that are 1 long. y goes up. */
    readonly at: readonly [x: number, y: number];
  }[];
  /** Between two of `atoms`. */
  readonly bonds: readonly {
    readonly a: number;
    readonly b: number;
    readonly order: number;
    readonly aromatic: boolean;
  }[];
  readonly rings: readonly (readonly number[])[];
}

/** A ligand with what is around it, to draw flat. */
export interface LigandDiagram extends FlatDrawing {
  readonly residues: readonly FocusResidue[];
  readonly links: readonly {
    readonly kind: InteractionKind;
    /** The ligand's end. Several for a ring or charged group. */
    readonly atoms: readonly number[];
    /** The place of the other end in `residues`. */
    readonly residue: number;
    readonly distance: number;
  }[];
}

/** Which of the four maps of allowed angles a residue goes by. */
export const TORSION_CLASSES = ['general', 'glycine', 'proline', 'pre_proline'] as const;
export type TorsionClass = (typeof TORSION_CLASSES)[number];

/** How the backbone turns at a residue, in degrees from -180 to 180. */
export interface Torsions extends ResidueRef {
  readonly phi: number;
  readonly psi: number;
  readonly class: TorsionClass;
}

/** What is known about each residue of a selection. */
export interface ResidueSummary extends ResidueRef {
  readonly molecule: MoleculeType;
  /** One letter; empty for what isn't in a polymer. */
  readonly code: string;
  /** The mean over its selected atoms. The confidence, in predicted models. */
  readonly b: number;
  readonly atoms: number;
  /** Whether its sulfur is bonded to that of another cysteine. */
  readonly bridged: boolean;
}

/** One distinct molecule of a file, however many copies of it there are (E13-S1). */
export interface EntitySummary {
  readonly kind: MoleculeType;
  /** What the file calls it, such as “Hemoglobin subunit alpha”. */
  readonly description: string;
  /** The component id of a ligand or ion, such as HEM. */
  readonly component: string;
  /** Its chemical name, for ligands and ions. */
  readonly chemicalName: string;
  readonly formula: string;
  /** In daltons; 0 when the file doesn't say. */
  readonly weight: number;
  /** Author chain ids that it is in. */
  readonly chains: readonly string[];
  /** How many copies the file has. */
  readonly copies: number;
  /** Residues in one copy of a polymer, or atoms of a ligand. */
  readonly residues: number;
  /** Scientific name of what it came from, or empty. */
  readonly organism: string;
  /** UniProt accessions, where the file names any. */
  readonly uniprot: readonly string[];
  readonly selection: string;
}

/** How a chain lines up with a sequence in UniProt, as the file's own alignment has it. */
export interface UniprotAlignment {
  readonly chain: string;
  readonly accession: string;
  /** The entry's name there, such as HBA_HUMAN. */
  readonly name: string;
  /** The first and last place in UniProt's numbering. */
  readonly from: number;
  readonly to: number;
  /** The author number of the residue that `from` is, so that features can be mapped. */
  readonly authorFrom: number;
}

/** How sure a predicted model is of itself, over its residues. */
export interface Confidence {
  readonly mean: number;
  /** Shares from 0 to 1, by the AlphaFold bands. */
  readonly veryHigh: number;
  readonly confident: number;
  readonly low: number;
  readonly veryLow: number;
}

/** What a file says about the entry it holds (E13-S1). */
export interface EntryFacts {
  /** The object it is about. */
  readonly object: string;
  readonly title: string;
  readonly pdb: string;
  /** The file's own keywords, such as “Oxygen transport”. */
  readonly keywords: string;
  readonly experiment: Experiment | null;
  /** How well the model fits the data, and data it was never fitted to. */
  readonly rWork: number | null;
  readonly rFree: number | null;
  /** ISO dates, or empty where the file doesn't say. */
  readonly deposited: string;
  readonly released: string;
  readonly citation: Citation | null;
  readonly entities: readonly EntitySummary[];
  readonly organisms: readonly string[];
  readonly alignments: readonly UniprotAlignment[];
  /** Residues of the sequence that the experiment couldn't see. */
  readonly missing: number;
  /** The chains they are in, with how many each lacks. */
  readonly missingChains: readonly { readonly chain: string; readonly residues: number }[];
  readonly predicted: boolean;
  readonly confidence: Confidence | null;
  readonly states: number;
  readonly assemblies: readonly AssemblySummary[];
  /** Residues with atoms in more than one place. */
  readonly alternateResidues: number;
  readonly hydrogens: boolean;
}

/** A chemical component, as the file's dictionary describes it (E13-S11). */
export interface ComponentFacts {
  /** Such as HEM. */
  readonly id: string;
  /** Such as “Protoporphyrin IX containing Fe”. */
  readonly name: string;
  readonly synonyms: string;
  readonly formula: string;
  /** In daltons; 0 when the file doesn't say. */
  readonly weight: number;
  readonly kind: 'ligand' | 'ion' | 'carbohydrate' | 'residue' | 'water';
  /** From the file's dictionary, for links to other databases. */
  readonly inchiKey: string;
  readonly smiles: string;
  /** How many of it there are in the selection, counting copies once. */
  readonly copies: number;
  readonly atoms: number;
  readonly selection: string;
  /** Flat, as it is in the structure; null when nothing of it is there. */
  readonly drawing: FlatDrawing | null;
}

/** Everything Heme can say about one residue (E13-S3). */
export interface ResidueFacts extends ResidueRef {
  readonly molecule: MoleculeType;
  /** One letter, empty for what isn't an amino acid or nucleotide. */
  readonly code: string;
  readonly component: ComponentFacts;
  /** What a modified residue was made from, if that is known. */
  readonly parent: string;
  /** H for helix, S for strand, L for loop, or empty. */
  readonly secondary: 'H' | 'S' | 'L' | '';
  readonly phi: number | null;
  readonly psi: number | null;
  /** The mean over its atoms, or the confidence in a predicted model. */
  readonly b: number;
  readonly occupancy: number;
  readonly atoms: number;
  readonly alternates: readonly string[];
  /** The cysteine its sulfur is bonded to, if there is one. */
  readonly bridge: ResidueRef | null;
  /** What the file says it takes part in, such as “Binding site for residue HEM A 142”. */
  readonly sites: readonly string[];
  /** Other residues and ligands it is bonded to, besides its neighbours in the chain. */
  readonly links: readonly ResidueRef[];
  readonly selection: string;
}

/** One of the shapes a side chain is usually found in (E13-S10). */
export interface Rotamer {
  /** As rotamer libraries write it, such as mtt180 or m-80. */
  readonly name: string;
  /** How often it is seen, from 0 to 1. */
  readonly frequency: number;
  /** χ1 onwards, in degrees. */
  readonly chis: readonly number[];
}

/** Two atoms that end up too close after a mutation. */
export interface Clash {
  readonly atom: string;
  readonly with: ResidueRef;
  readonly otherAtom: string;
  readonly distance: number;
  /** How much closer than their radii allow, in ångströms. */
  readonly overlap: number;
}

/** What changed when one residue was made into another (E13-S10). */
export interface Mutation {
  readonly residue: ResidueRef;
  /** The component it was, and the one it is now. */
  readonly from: string;
  readonly to: string;
  readonly rotamer: Rotamer | null;
  readonly clashes: readonly Clash[];
  /** Interactions of the old side chain that are gone, and those the new one makes. */
  readonly lost: readonly Interaction[];
  readonly gained: readonly Interaction[];
  readonly selection: string;
}

/** The area that the middle of a water molecule can reach, in Å². */
export interface ResidueArea extends ResidueRef {
  readonly area: number;
  /** Compared with the most there can be for its kind. Null for other than amino acids. */
  readonly relative: number | null;
}

export interface Disulfide {
  readonly from: ResidueRef;
  readonly to: ResidueRef;
  /** Between the sulfurs, in ångströms. */
  readonly distance: number;
  /** Around the bond between them, in degrees. */
  readonly dihedral: number;
}

/** How far each residue is from each other one. */
export interface DistanceMap {
  readonly residues: readonly ResidueRef[];
  /** Row by row, in ångströms. */
  readonly distances: Float32Array;
}

/** How well two sets of atoms fit on each other. */
export interface Superposition {
  /** Over the atoms that were used, in ångströms. */
  readonly rmsd: number;
  readonly atoms: number;
  /** How many more were paired, but left out because they lie too far apart. */
  readonly rejected: number;
  /**
   * From 0 to 1, by the length of the shorter one; above 0.5 for the same fold. Only when
   * structures were compared.
   */
  readonly score?: number;
}

/** How residues were paired: by their sequence, or by the shape of the backbone. */
export const ALIGN_METHODS = ['sequence', 'structure'] as const;
export type AlignMethod = (typeof ALIGN_METHODS)[number];

/** Two residues that take the same place in two structures. */
export interface ResiduePair {
  readonly mobile: ResidueRef;
  readonly target: ResidueRef;
  /** Whether both are the same amino acid or nucleotide. */
  readonly identical: boolean;
  /** Between their Cα or C4' atoms where they are now, in ångströms. Null if one has none. */
  readonly distance: number | null;
}

/** The last two structures that `superpose` laid on each other. */
export interface ComparisonSummary {
  readonly by: AlignMethod;
  /** The object that moved, and the one that it was fitted on. */
  readonly mobile: string;
  readonly target: string;
  readonly result: Superposition;
  /** In the order of the sequences. */
  readonly pairs: readonly ResiduePair[];
}

/** How the states of an object fit on one of them. */
export interface EnsembleFit {
  readonly atoms: number;
  readonly reference: number;
  /** Of every state, in ångströms; 0 for the reference. */
  readonly rmsds: readonly number[];
}

/** How far a residue strays from its mean place, over all states of an object. */
export interface ResidueFluctuation extends ResidueRef {
  /** The root of the mean square, in ångströms, for its Cα or C4' atom. */
  readonly rmsf: number;
}

export type AtomFormat = 'pdb' | 'mmcif';

/** How much a click picks. A molecule is everything held together by covalent bonds. */
export const GRANULARITIES = ['atom', 'residue', 'chain', 'molecule', 'object'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export type MouseMode = 'simple' | 'pymol';

/** How the scene is looked at, apart from where the camera is. */
export interface ViewOptions {
  readonly projection: 'perspective' | 'orthographic';
  /** Vertical, in degrees. */
  readonly fieldOfView: number;
  /** Fade what is further away into the background. */
  readonly fog: boolean;
  readonly axes: boolean;
  readonly motion: 'still' | 'rock' | 'spin';
  readonly background: Rgb;
  readonly mouseMode: MouseMode;
  readonly granularity: Granularity;
  /** Explain data-driven colours next to the scene. */
  readonly legend: boolean;
  /** How many states a second to show while they are played. */
  readonly frameRate: number;
  /** How long a movement takes from one end to the other, in seconds. */
  readonly moveSeconds: number;
  /** List the sequences of what is turned on. */
  readonly sequence: boolean;
  readonly shadows: boolean;
  /** Darken corners and pockets, where less light would get. */
  readonly occlusion: boolean;
  readonly look: Look;
  /** A look for the whole picture, which takes Heme's own renderer. */
  readonly art: Art;
  /**
   * Atoms that light what is around them: a selection, `on` for the main ligands, or nothing. With
   * `auto`, as at first, small ones such as acetate stay dark, and more is left of the other light.
   */
  readonly lamp: string;
  readonly lampColor: Rgb;
  /** 1 is the usual, and 0 is dark. */
  readonly lampBrightness: number;
  /**
   * What a lens is focused on: a selection, `on` for the middle of the view, or nothing. With
   * `auto`, as at first, it is on the ligand that shines in front, and blurs whole molecules less.
   */
  readonly lens: string;
  /** How much it blurs everything else. 1 is the usual. */
  readonly lensBlur: number;
  /** What the lines of the electric field begin or end near: a selection, `on` for all, or nothing. */
  readonly field: string;
  /** How fast sparks go along them. 1 is the usual, and at 0 they stand still. */
  readonly fieldSpeed: number;
  /** What hollows filled with mist have to be near: a selection, `on` for all of them, or nothing. */
  readonly hollows: string;
  /** How far apart their walls may be, in ångströms. */
  readonly hollowWidth: number;
  /** How bright the light is that comes from everywhere, from 0 to 1. */
  readonly ambient: number;
  /** The same for the light that comes from one side, and shapes things. */
  readonly direct: number;
  /** How much things shine, from 0 to 1. */
  readonly specular: number;
  /** How small and sharp the bright spots are, from 0 to 100. */
  readonly shininess: number;
  /** Whether pictures have the background in them, or nothing there. */
  readonly opaquePictures: boolean;
}

/**
 * How everything is drawn: as it is, with a black line around it, as nothing but the lines, or with
 * lines and few shades, as in a comic. PyMOL numbers these from 0 to 3.
 */
export const LOOKS = ['normal', 'outlined', 'lines', 'comic'] as const;
export type Look = (typeof LOOKS)[number];

/**
 * The slab of the scene that is drawn, in ångströms from the point the camera turns around:
 * `near` towards the viewer, `far` away from them. Either is negative on the other side.
 */
export interface Clipping {
  readonly near: number;
  readonly far: number;
  /** At this distance on both sides, nothing is cut away. */
  readonly depth: number;
}

/** A lamp is one residue, such as a heme. */
export interface LampSummary {
  readonly count: number;
  /** How many there can be. */
  readonly most: number;
  /** Whether they light what is around them, which takes Heme's own renderer. */
  readonly light: boolean;
}

/** The lines of the electric field that are drawn. */
export interface FieldSummary {
  readonly lines: number;
  /** Whether they can be drawn, which takes Heme's own renderer. */
  readonly drawn: boolean;
}

/** The channels, pockets and cavities that are filled with mist. */
export interface HollowsSummary {
  /** Of each, in Å³, from the largest. These are rough. */
  readonly volumes: readonly number[];
  /** Whether they can be drawn, which takes Heme's own renderer. */
  readonly drawn: boolean;
}

export interface ViewState extends ViewOptions {
  readonly clipping: Clipping;
  /** What the colours of the field lines mean, while there are some to see. */
  readonly fieldLegend: Legend | null;
  /** The same for hollows. */
  readonly hollowsLegend: Legend | null;
}

/** A set of atoms with a name. */
export interface SelectionSummary {
  readonly name: string;
  /** Whether its atoms are marked in the 3D view. At most one selection is. */
  readonly active: boolean;
  readonly atoms: number;
  readonly residues: number;
  readonly chains: number;
}

/** A click or tap in the 3D view. */
export interface Pick {
  /** Null when there was nothing there. */
  readonly atom: AtomInfo | null;
  readonly button: 'left' | 'middle' | 'right';
  readonly double: boolean;
  /** Shift was held, to add to the selection or take away from it. */
  readonly extend: boolean;
  /** Whether the atom belongs to the active selection. */
  readonly selected: boolean;
  /** Where on the page. */
  readonly x: number;
  readonly y: number;
}

export type Axis = 'x' | 'y' | 'z';

/** PyMOL's ways to cut the scene. Positive distances move a plane towards the viewer. */
export const CLIP_MODES = ['near', 'far', 'move', 'slab', 'atoms'] as const;
export type ClipMode = (typeof CLIP_MODES)[number];

/** What a movement from one structure to another is like. */
export interface MorphSummary {
  readonly name: string;
  /** The object that it starts from. This can be the one that was named last. */
  readonly from: string;
  readonly to: string;
  readonly chains: number;
  /** Chains that the other structure has no partner for. */
  readonly leftOut: number;
  /** What only one of the two has, bound to what both have: it comes or goes on the way. */
  readonly arriving: readonly string[];
  readonly leaving: readonly string[];
  /** How far the backbone goes in ångströms, as an RMSD and at most. */
  readonly rmsd: number;
  readonly farthest: number;
}

export interface EngineEvents {
  objects: readonly ObjectSummary[];
  selections: readonly SelectionSummary[];
  measurements: readonly MeasurementSummary[];
  interactions: readonly InteractionSummary[];
  densities: readonly DensitySummary[];
  focus: FocusSummary | null;
  comparison: ComparisonSummary | null;
  view: ViewState;
  /** An object is at a place between its states, counting from 1. */
  glide: { readonly name: string; readonly place: number };
  hover: AtomInfo | null;
  pick: Pick;
  /** A label was dragged, and `offsetLabels` can put it there. */
  labelDrop: { readonly target: string; readonly offset: Vec3 };
  /** The browser took the GPU away, or gave it back. */
  context: 'lost' | 'restored';
}

export type Unsubscribe = () => void;

/** `selection` everywhere below is a PyMOL-style expression; empty means everything. */
export interface Engine {
  on<K extends keyof EngineEvents>(
    event: K,
    listener: (value: EngineEvents[K]) => void,
  ): Unsubscribe;

  /** Replaces an object of the same name. `onDrawing` runs once the file has been read. */
  load(name: string, source: StructureSource, onDrawing?: () => void): Promise<ObjectSummary>;
  /** Take away an object, a measurement or interactions, or forget the name of a selection. */
  remove(name: string): Promise<void>;
  /** Turn an object, a measurement, interactions or the members of a group on or off, or mark a selection. */
  setEnabled(name: string, enabled: boolean): Promise<void>;
  /** Give an object, selection, measurement, set of interactions or group another name. */
  rename(name: string, to: string): Promise<void>;
  /**
   * Make an object from part of another, which looks the same. With `move`, the other loses those
   * atoms. With `state`, it has only that state. Replaces an object of the same name.
   */
  create(
    name: string,
    selection: string,
    options?: { readonly move?: boolean; readonly state?: number },
  ): Promise<ObjectSummary>;
  /** Take atoms away for good. Objects without any left go too. Returns how many it took. */
  removeAtoms(selection: string): Promise<number>;
  /** Put objects in a group, which is made if it isn't there, or for null in none. */
  setGroup(names: readonly string[], group: string | null): void;
  /** List objects together in this order: where the first of them is now, or at an end. */
  order(names: readonly string[], location: 'current' | 'top' | 'bottom'): void;
  /** Show another state. Colours and representations carry over. */
  setState(name: string, state: number): Promise<void>;
  /** Draw all states at once, or only the current one. */
  setAllStates(name: string, all: boolean): Promise<void>;
  /** Show a biological assembly, or the asymmetric unit for null, and fit it to the view. */
  setAssembly(name: string, assembly: string | null): Promise<void>;
  /**
   * Make an object of `states` states that lead from one structure to another, which has the same
   * molecule in another shape. The first and the last are what was measured. The others aren't.
   */
  morph(name: string, from: string, to: string, states: number): Promise<MorphSummary>;
  /** Whether an object can be anywhere between its states. Otherwise it goes from one to the next. */
  canGlide(name: string): boolean;
  /** Have a movement go there and back, over and over, or come to rest at the nearest state. */
  setMoving(name: string, moving: boolean): Promise<void>;
  /**
   * Work out helices and strands from the coordinates, in place of what the file says. Returns how
   * many residues are in each.
   */
  assignSecondary(object: string): Promise<{ helix: number; strand: number }>;
  /** Add the hydrogens that the atoms of a selection lack. Returns how many. */
  addHydrogens(selection: string): Promise<number>;
  /**
   * Make objects from the neighbours of `object` in its crystal that come within `distance`
   * ångströms of a selection. Returns their names, which start with `prefix`.
   */
  addSymmetryMates(
    prefix: string,
    object: string,
    selection: string,
    distance: number,
  ): Promise<readonly string[]>;
  objects(): readonly ObjectSummary[];

  /**
   * Move the object of `mobile` so that these atoms fit on `target`. Residues are paired by their
   * sequence, or by the shape of the backbone. Pairs that end up more than `cutoff` times the RMSD
   * apart are left out, `cycles` times over.
   */
  superpose(
    mobile: string,
    target: string,
    options: {
      readonly by: AlignMethod;
      readonly cutoff?: number;
      readonly cycles?: number;
    },
  ): Promise<Superposition>;
  /** What `superpose` paired last, or null if one of the two is gone. */
  comparison(): ComparisonSummary | null;
  /**
   * Move an object so that atoms fit on others: the first of a selection on the first of the one
   * that it is paired with, and so on. All that move are of one object.
   */
  fitAtoms(pairs: readonly (readonly [mobile: string, target: string])[]): Promise<Superposition>;
  /** Fit all states of an object on one of them, by the atoms of a selection. */
  fitStates(selection: string, reference: number): Promise<EnsembleFit>;
  /** How much residues move between the states of their object, as those lie now. */
  fluctuations(selection: string): Promise<readonly ResidueFluctuation[]>;
  /** Compare atoms with the same residue numbers and names, where they are or fitted together. */
  compare(mobile: string, target: string, fit: boolean): Superposition;

  /** Draw distances or an angle. Distances between atoms go between all pairs up to `cutoff`. */
  measure(
    kind: MeasurementKind,
    name: string,
    selections: readonly string[],
    options?: { readonly mode?: MeasureMode; readonly cutoff?: number | undefined },
  ): Promise<MeasurementSummary>;
  measurements(): readonly MeasurementSummary[];
  /** Every value of every measurement, in order. */
  measuredValues(): readonly MeasuredValue[];
  /**
   * Put a dot on each selection, or in its middle, to show what is about to be measured. Until that
   * is over, with null, single atoms light up under the pointer.
   */
  mark(selections: readonly string[] | null): Promise<void>;
  /** Change how measurements look: one, or all and any made later. */
  setDashes(change: Partial<DashOptions>, name?: string): Promise<void>;
  dashes(name?: string): DashOptions;

  /**
   * Find and draw the interactions between two selections, or between one and all of the objects
   * that it is in, itself included.
   */
  findInteractions(
    name: string,
    selection: string,
    others: string | null,
    kinds?: readonly ContactKind[],
  ): Promise<InteractionSummary>;
  /** Find and draw the hydrogen bonds within the backbone of a selection. */
  findBackboneBonds(name: string, selection: string): Promise<InteractionSummary>;
  interactions(): readonly InteractionSummary[];
  /** Every interaction of one set, or of all. */
  interactionList(name?: string): readonly Interaction[];
  /** Draw some kinds of interactions or not: in one set, or in all. */
  showInteractions(kinds: readonly InteractionKind[], shown: boolean, name?: string): Promise<void>;

  /** Where to look for the density around a selection, which has to be of a single object. */
  densitySite(selection: string): DensitySite;
  /** Draw a map that was downloaded: 2Fo–Fc and Fo–Fc for a crystal, or one from cryo-EM. */
  showDensity(request: DensityRequest): Promise<readonly DensitySummary[]>;
  /** Change how one map is drawn, or all of them. */
  changeDensity(change: DensityChange, name?: string): Promise<void>;
  densities(): readonly DensitySummary[];
  /** How high a map is at each atom that it was asked for, hydrogens left out, as `level` counts. */
  densityAt(name: string): readonly number[];

  /**
   * Draw a ligand or an interface with the residues around it and their interactions, and dim the
   * rest. With null, nothing is dimmed any more. The camera stays where it is.
   */
  focus(target: FocusTarget | null): Promise<FocusSummary | null>;
  focused(): FocusSummary | null;
  /** The ligand in focus, or null if there is none. */
  diagram(): LigandDiagram | null;

  /** What the file of an object says about its entry (E13-S1). */
  entry(name: string): EntryFacts;
  /** Everything about the first residue of a selection (E13-S3). */
  residueFacts(selection: string): Promise<ResidueFacts>;
  /** The ligands, ions and sugars of a selection, each kind once (E13-S11). */
  components(selection: string): Promise<readonly ComponentFacts[]>;
  /** The shapes a side chain of this component is usually found in. */
  rotamers(component: string): readonly Rotamer[];
  /**
   * Make the residue of a selection into another amino acid, keeping its backbone, and put its
   * side chain in a rotamer of the library. Only the geometry: nothing is minimized (E13-S10).
   */
  mutate(selection: string, to: string, options?: { readonly rotamer?: string }): Promise<Mutation>;
  /** What `mutate` changed last in this view, or null while nothing has been. */
  mutation(): Mutation | null;

  /** Of residues of proteins that have both neighbours. */
  torsions(selection: string): readonly Torsions[];
  residues(selection: string): readonly ResidueSummary[];
  /** What solvent can reach of a selection, with all else that is in its objects around it. */
  areas(selection: string): Promise<readonly ResidueArea[]>;
  disulfides(selection: string): readonly Disulfide[];
  /** Between the alpha carbons of residues, or their closest atoms. Not for ligands or water. */
  distances(selection: string, between: 'trace' | 'closest'): DistanceMap;

  /** The chains of an object; none if it is gone. The same array as before if nothing changed. */
  sequences(name: string): readonly SequenceChain[];
  /** How a chain of `sequences` looks now, or null if it is gone. */
  sequenceLook(name: string, chain: string): SequenceLook | null;
  /** Light up the residue of an atom, as if the pointer were on it, or nothing. */
  point(at: Omit<AtomRef, 'model'> | null): void;

  count(selection: string): number;
  /** The corners of the box around a selection, in ångströms. */
  extent(selection: string): { readonly min: Vec3; readonly max: Vec3 };
  /** What `parts` say about each atom of a selection, up to `most` of them. */
  list(selection: string, parts: readonly LabelPart[], most: number): readonly string[];
  /** The text of a file with the atoms of a selection, where they are now, and how many it has. */
  exportAtoms(
    selection: string,
    format: AtomFormat,
  ): { readonly text: string; readonly count: number };
  show(representation: Representation, selection: string): Promise<void>;
  /** Without a representation, hides everything. */
  hide(representation: Representation | null, selection: string): Promise<void>;
  setColor(coloring: Coloring, selection: string): Promise<void>;
  /**
   * Write next to atoms what `parts` say, or nothing if there are none. What is the same for a
   * whole residue or chain is written once for each. Returns how many labels there are.
   */
  label(selection: string, parts: readonly LabelPart[]): Promise<number>;
  /**
   * Put the labels of a selection this far from their usual place, along the axes of the file, or
   * the value of a measurement. Returns how many there are.
   */
  offsetLabels(target: string, offset: Vec3): Promise<number>;
  /** How far the first label of a selection, or the value of a measurement, was put. */
  labelOffset(target: string): Vec3;
  /** Let labels be dragged with the pointer. Wherever there is none, it turns the scene. */
  dragLabels(on: boolean): void;
  /** Change how representations look: of one object, or of all, including any loaded later. */
  setDrawing(change: Partial<DrawingOptions>, object?: string): Promise<void>;
  /** How an object is drawn, or one that is still to come. */
  drawing(object?: string): DrawingOptions;

  /** Draw the unit cell of every object that `selection` touches, or take it away. */
  setUnitCell(visible: boolean, selection: string): Promise<void>;

  /** Give a set of atoms a name that selections can use, and mark them. */
  select(name: string, selection: string): SelectionSummary;
  /** Stop marking the active selection. Its name still works. */
  deselect(): void;
  selections(): readonly SelectionSummary[];

  /** Fit a selection to the view, with `buffer` ångströms around it. */
  zoom(selection: string, buffer?: number): void;
  /** Turn around the middle of a selection from now on, and put it in the middle of the view. */
  center(selection: string): void;
  /** Fit a selection to the view with its longest side across and its shortest towards you. */
  orient(selection: string): void;
  /** Fit everything to the view, as the file has it: x to the right and y up. */
  resetView(): void;
  /** Rotate the scene around an axis of the screen; z points at the viewer. */
  turn(axis: Axis, degrees: number, durationMs?: number): void;
  /** Slide the scene along an axis of the screen, in ångströms. */
  move(axis: Axis, distance: number, durationMs?: number): void;
  /** Above 1 makes everything larger. */
  magnify(factor: number, durationMs?: number): void;
  clip(mode: ClipMode, distance: number, selection?: string): void;
  setClipping(planes: { near?: number; far?: number }): void;
  view(): ViewState;
  /** What `selection` would light, or what is lit now. */
  lamps(selection?: string): LampSummary;
  field(): FieldSummary;
  hollows(): HollowsSummary;
  /** Resolves once a new background's colours are on the molecules too. */
  configure(options: Partial<ViewOptions>): Promise<void>;
  getView(): CameraView;
  setView(view: CameraView, durationMs?: number): void;
  /** A PNG of the scene as it is, or on another background, with the colours for that. */
  captureImage(options?: CaptureOptions): Promise<CapturedImage>;
  /**
   * Draw the pictures of a movie, one after the other. The view stands still meanwhile, and is as
   * it was before when this is done or was given up.
   */
  film(options: FilmOptions): Promise<void>;

  /** What is drawn of an object. */
  appearance(name: string): readonly AppearanceLayer[];
  origin(name: string): Origin;

  /** Remember the scene, to come back to it. */
  snapshot(): Snapshot;
  /**
   * Make everything as it was, also what was removed since. With `camera` off, that stays where it
   * is.
   */
  restore(snapshot: Snapshot, options: { readonly camera: boolean }): Promise<void>;
  /** Make the objects that are still there look as they did, and go to where the camera was. */
  recall(snapshot: Snapshot, durationMs?: number): Promise<void>;
  /** Nobody will `restore` this one any more, so what was removed since can go for good. */
  release(snapshot: Snapshot): void;

  dispose(): void;
}

export interface CaptureOptions {
  /** Without one, whatever the view has, or nothing if pictures are to have none. */
  readonly background?: Rgb | 'transparent';
  /** In pixels. The view's own size if left out; with only one, in the same proportions. */
  readonly width?: number;
  readonly height?: number;
  readonly shadows?: boolean;
}

export interface CapturedImage {
  readonly image: Blob;
  /** Legends that belong to the picture but aren't in it. */
  readonly legends: readonly Legend[];
  /** Whether the background calls for dark text. */
  readonly light: boolean;
  /** How many of its pixels are as large as one CSS pixel of the view. */
  readonly scale: number;
}

/** What the camera does in a movie. Degrees go once around, or to both sides for `rock`. */
export type Shot =
  | { readonly kind: 'turntable' | 'rock'; readonly seconds: number; readonly degrees: number }
  /** The camera stays, and movements go there and back once. */
  | { readonly kind: 'movement'; readonly seconds: number }
  /** From each scene to the next, and staying at each for a while. */
  | {
      readonly kind: 'scenes';
      readonly scenes: readonly Snapshot[];
      readonly seconds: number;
      readonly hold: number;
    };

export interface FilmOptions {
  readonly shot: Shot;
  /** In pixels. */
  readonly width: number;
  readonly height: number;
  /** Pictures a second. */
  readonly frameRate: number;
  readonly signal: AbortSignal;
  /** The next picture waits until this is done. */
  onFrame(frame: Frame): Promise<void>;
}

export interface Frame {
  /** Red, green, blue and alpha of each pixel, row by row from the top. */
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Counting from 0. */
  readonly index: number;
  readonly count: number;
}

/** What is drawn of an object, in the words that a figure's legend needs. */
export interface AppearanceLayer {
  readonly representation: Representation;
  /** How much of the protein, DNA or RNA is in it. */
  readonly polymer: 'all' | 'some' | 'none';
  /** The residues of it, such as HIS 87, if there are only a few. */
  readonly residues: readonly string[];
  /** Component ids of ligands and ions in it. */
  readonly ligands: readonly string[];
  readonly waters: boolean;
  /** What its atoms got their colours from, most atoms first. */
  readonly colorings: readonly Coloring[];
}

/** An article about a structure. */
export interface Citation {
  readonly authors: readonly string[];
  readonly title: string;
  readonly journal: string;
  readonly year: number | null;
  readonly volume: string;
  readonly pages: string;
  readonly doi: string;
  readonly pubmed: string;
}

/** Where a structure comes from, as far as its file says. */
export interface Origin {
  /** The entry in the PDB, such as 4HHB, or empty. */
  readonly pdb: string;
  /** Null when nothing was published, or the file doesn't say. */
  readonly citation: Citation | null;
}

/** Who draws: Mol*, or our own renderer, which needs WebGPU. */
export type RendererName = 'molstar' | 'heme';

export interface EngineOptions {
  readonly renderer: RendererName;
  readonly background: Rgb;
  readonly palette: MoleculePalette;
  readonly mouseMode: MouseMode;
  readonly sequence: boolean;
  /** Let nothing move that wasn't asked to. */
  readonly still?: boolean;
}

export type EngineErrorCode =
  | 'webgl-unavailable'
  | 'webgpu-unavailable'
  | 'unreadable-structure'
  | 'bad-selection'
  | 'unknown-object'
  | 'unknown-state'
  | 'unknown-assembly'
  | 'no-unit-cell'
  | 'bad-name'
  | 'several-objects'
  | 'too-many-states'
  | 'nothing-selected'
  | 'drawing-failed'
  | 'nothing-to-color'
  | 'cannot-measure'
  | 'cannot-align'
  | 'cannot-analyse'
  | 'cannot-mutate'
  | 'cannot-export'
  | 'no-hydrogens'
  | 'no-density'
  | 'missing-file';

export class EngineError extends Error {
  override readonly name = 'EngineError';
  constructor(
    readonly code: EngineErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
