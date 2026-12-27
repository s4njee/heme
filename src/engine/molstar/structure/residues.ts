import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { ModelSecondaryStructure } from 'molstar/lib/mol-model-formats/structure/property/secondary-structure';
import { SecondaryStructureProvider } from 'molstar/lib/mol-model-props/computed/secondary-structure';
import {
  type Model,
  type StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import {
  getDnaOneLetterCode,
  getProteinOneLetterCode,
  getRnaOneLetterCode,
} from 'molstar/lib/mol-model/sequence/constants';
import { isNucleic, isProtein } from 'molstar/lib/mol-model/structure/model/types';
import type { MoleculeType, Polarity, ResidueType } from '../../types';

type Location = StructureElement.Location;

export const isPolymer = (location: Location) => Props.entity.type(location) === 'polymer';
export const isPolymerProtein = (location: Location) =>
  isPolymer(location) && isProtein(kindOf(location));
export const isPolymerNucleic = (location: Location) =>
  isPolymer(location) && isNucleic(kindOf(location));

function kindOf({ unit, element }: Location) {
  const { atomicHierarchy } = unit.model;
  const residue = atomicHierarchy.residueAtomSegments.index[element]!;
  return atomicHierarchy.derived.residue.moleculeType[residue]!;
}

/** Mol*'s flags for secondary structure; its own names for them can't be imported. */
const HELIX = 2;
const BETA = 4;

/** H, S or L for the residues of proteins, and nothing for anything else. */
export function secondaryStructure(location: Location): 'H' | 'S' | 'L' | '' {
  const { unit, structure } = location;
  if (!Unit.isAtomic(unit) || !isPolymerProtein(location)) return '';
  // What the cartoon was drawn from, or before there is one, what the file says.
  const assigned =
    SecondaryStructureProvider.get(structure).value?.get(unit.invariantId) ??
    ModelSecondaryStructure.Provider.get(unit.model);
  if (!assigned) return 'L';
  const type = assigned.type[assigned.getIndex(unit.residueIndex[location.element]!)]!;
  if (type & HELIX) return 'H';
  return type & BETA ? 'S' : 'L';
}

export function moleculeType(location: Location): MoleculeType {
  const type = Props.entity.type(location);
  if (type === 'water') return 'water';
  if (type === 'branched') return 'carbohydrate';
  if (type !== 'polymer') return residueSize(location) === 1 ? 'ion' : 'ligand';
  if (isPolymerNucleic(location)) {
    // Hybrids have both, so the residue decides: those of DNA are called DA, DC and so on.
    return /^D[ACGTUIN]$/.test(Props.atom.label_comp_id(location)) ? 'dna' : 'rna';
  }
  return 'protein';
}

export function residueSize({ unit, element }: Location): number {
  if (!Unit.isAtomic(unit)) return Number.POSITIVE_INFINITY;
  const { index, offsets } = unit.model.atomicHierarchy.residueAtomSegments;
  const residue = index[element]!;
  return offsets[residue + 1]! - offsets[residue]!;
}

const predicted = new WeakSet<Model>();

/** PDB files have no field for it, only their title. */
export function markPredicted(model: Model): void {
  predicted.add(model);
}

/** What goes for `original` goes for its copy. */
export function predictLike(original: Model, copy: Model): void {
  if (predicted.has(original)) predicted.add(copy);
}

/** Whether the B-factor column holds the program's confidence, from 0 to 100. */
export function isPredicted(model: Model): boolean {
  const { sourceData } = model;
  return (
    predicted.has(model) ||
    (MmcifFormat.is(sourceData) && sourceData.data.db.ma_qa_metric._rowCount > 0)
  );
}

export interface AminoAcid {
  readonly type: ResidueType;
  readonly polarity: Polarity;
  /** Of the side chain at pH 7. Histidine is protonated about one time in ten. */
  readonly charge: 'positive' | 'partial' | 'neutral' | 'negative';
  /** Kyte and Doolittle's scale (1982): 4.5 for the most hydrophobic, -4.5 for the least. */
  readonly hydropathy: number;
}

const aminoAcid = (
  type: ResidueType,
  polarity: Polarity,
  hydropathy: number,
  charge: AminoAcid['charge'] = 'neutral',
): AminoAcid => ({ type, polarity, hydropathy, charge });

/** Grouped as in Lehninger's Principles of Biochemistry. */
const AMINO_ACIDS: Readonly<Record<string, AminoAcid>> = {
  GLY: aminoAcid('aliphatic', 'nonpolar', -0.4),
  ALA: aminoAcid('aliphatic', 'nonpolar', 1.8),
  PRO: aminoAcid('aliphatic', 'nonpolar', -1.6),
  VAL: aminoAcid('aliphatic', 'nonpolar', 4.2),
  LEU: aminoAcid('aliphatic', 'nonpolar', 3.8),
  ILE: aminoAcid('aliphatic', 'nonpolar', 4.5),
  MET: aminoAcid('aliphatic', 'nonpolar', 1.9),
  PHE: aminoAcid('aromatic', 'nonpolar', 2.8),
  TYR: aminoAcid('aromatic', 'polar', -1.3),
  TRP: aminoAcid('aromatic', 'nonpolar', -0.9),
  SER: aminoAcid('polar', 'polar', -0.8),
  THR: aminoAcid('polar', 'polar', -0.7),
  CYS: aminoAcid('polar', 'polar', 2.5),
  ASN: aminoAcid('polar', 'polar', -3.5),
  GLN: aminoAcid('polar', 'polar', -3.5),
  LYS: aminoAcid('basic', 'charged', -3.9, 'positive'),
  ARG: aminoAcid('basic', 'charged', -4.5, 'positive'),
  HIS: aminoAcid('basic', 'charged', -3.2, 'partial'),
  ASP: aminoAcid('acidic', 'charged', -3.5, 'negative'),
  GLU: aminoAcid('acidic', 'charged', -3.5, 'negative'),
};

/** Common variants, by what they were made from. */
const PARENTS: Readonly<Record<string, string>> = {
  MSE: 'MET',
  HYP: 'PRO',
  CSO: 'CYS',
  CSD: 'CYS',
  CME: 'CYS',
  CYX: 'CYS',
  SEC: 'CYS',
  MLY: 'LYS',
  M3L: 'LYS',
  PYL: 'LYS',
  HID: 'HIS',
  HIE: 'HIS',
  HIP: 'HIS',
};

const PHOSPHORYLATED_FROM: Readonly<Record<string, string>> = {
  SEP: 'SER',
  TPO: 'THR',
  PTR: 'TYR',
};

/** What a modified residue was made from, if it is a common one. */
export function parentOf(component: string): string | undefined {
  return PHOSPHORYLATED_FROM[component] ?? PARENTS[component];
}

/** The amino acids and nucleotides that cells build with, or one that nobody could identify. */
export function isStandard(component: string): boolean {
  return component in AMINO_ACIDS || /^(D?[ACGTUN]|UNK|ASX|GLX)$/.test(component);
}

/** The one-letter code of an amino acid or nucleotide, or X. */
export function letterOf(component: string): string {
  const letters = [getProteinOneLetterCode, getRnaOneLetterCode, getDnaOneLetterCode].map((code) =>
    code(component),
  );
  return letters.find((letter) => letter !== 'X') ?? 'X';
}

/** Phosphates make these acidic. */
const PHOSPHORYLATED: Readonly<Record<string, AminoAcid>> = {
  SEP: aminoAcid('acidic', 'charged', -3.5, 'negative'),
  TPO: aminoAcid('acidic', 'charged', -3.5, 'negative'),
  PTR: aminoAcid('acidic', 'charged', -3.5, 'negative'),
};

/** Undefined for anything but a known residue of a protein. */
export function aminoAcidAt(location: Location): AminoAcid | undefined {
  if (!isPolymerProtein(location)) return undefined;
  const name = Props.atom.label_comp_id(location);
  return PHOSPHORYLATED[name] ?? AMINO_ACIDS[PARENTS[name] ?? name];
}

const BASES: Readonly<Record<string, ResidueType>> = {
  A: 'adenine',
  C: 'cytosine',
  G: 'guanine',
  T: 'thymine',
  U: 'thymine',
};

export function baseAt(location: Location): ResidueType | undefined {
  if (!isPolymerNucleic(location)) return undefined;
  const [, base] = /^D?([ACGTU])$/.exec(Props.atom.label_comp_id(location)) ?? [];
  return base ? BASES[base] : undefined;
}
