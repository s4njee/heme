import type { FlatDrawing } from '../engine';

/**
 * The 20 amino acids as a student meets them: names, codes, what their side chains are like, and
 * a drawing of each (E13-S3, E13-S4). The drawings are built here rather than read from a
 * structure, so the chart works before anything is loaded.
 */

export const AMINO_ACID_GROUPS = ['nonpolar', 'aromatic', 'polar', 'acidic', 'basic'] as const;
export type AminoAcidGroup = (typeof AMINO_ACID_GROUPS)[number];

export const GROUP_NAMES: Readonly<Record<AminoAcidGroup, string>> = {
  nonpolar: 'Nonpolar, aliphatic',
  aromatic: 'Aromatic',
  polar: 'Polar, uncharged',
  acidic: 'Acidic (negative at pH 7)',
  basic: 'Basic (positive at pH 7)',
};

export const GROUP_ABOUT: Readonly<Record<AminoAcidGroup, string>> = {
  nonpolar:
    'Greasy side chains that water pushes together. They gather in the core of a folded protein.',
  aromatic:
    'Flat rings. They are greasy too, but large and able to stack on each other and on nucleotide bases.',
  polar:
    'They carry no charge, but their oxygens, nitrogens and sulfurs make hydrogen bonds. Serine, threonine and tyrosine are also what kinases add phosphate to.',
  acidic:
    'Carboxylic acids, so they give up a proton and sit as −COO⁻ at pH 7. They bind metals and positive side chains.',
  basic:
    'They take up a proton and sit as cations at pH 7 — histidine only about one time in ten, which is why it works so well in active sites.',
};

export interface AminoAcid {
  /** The three-letter component id, as the files write it. */
  readonly component: string;
  /** One letter. */
  readonly code: string;
  /** Three letters, as people write them. */
  readonly short: string;
  readonly name: string;
  readonly group: AminoAcidGroup;
  /** In a chain, in daltons; a free amino acid weighs 18 more. */
  readonly weight: number;
  /** Of the side chain, where it has one worth knowing (Lehninger). */
  readonly pKa: number | null;
  /** Kyte and Doolittle: above zero is water-shy. */
  readonly hydropathy: number;
  /** One sentence on what it is for. */
  readonly note: string;
  readonly drawing: FlatDrawing;
}

/** One atom of a drawing: where it hangs from, and which way, in twelfths of a turn. */
type Step = readonly [name: string, from: string, direction: number, order?: number];

const DEGREE = Math.PI / 180;

/** Both ends are charged at pH 7. */
const ENDS: Readonly<Record<string, { readonly charge: number; readonly hydrogens: number }>> = {
  N: { charge: 1, hydrogens: 3 },
  OXT: { charge: -1, hydrogens: 0 },
};

/** Walk the atoms of a molecule out from the nitrogen, a bond at a time. */
function sketch(
  steps: readonly Step[],
  options: {
    readonly close?: readonly (readonly [string, string, number?])[];
    readonly rings?: readonly (readonly string[])[];
    readonly aromatic?: readonly string[];
    readonly charges?: Readonly<Record<string, number>>;
    readonly hydrogens?: Readonly<Record<string, number>>;
  } = {},
): FlatDrawing {
  const places = new Map<string, readonly [number, number]>([['N', [0, 0.866]]]);
  const order = ['N'];
  const bonds: { a: number; b: number; order: number; aromatic: boolean }[] = [];
  const aromatic = new Set(options.aromatic ?? []);
  const isAromatic = (a: string, b: string) => aromatic.has(a) && aromatic.has(b);
  for (const [name, from, direction, bond = 1] of steps) {
    const at = places.get(from)!;
    const angle = direction * 30 * DEGREE;
    places.set(name, [at[0] + Math.cos(angle), at[1] + Math.sin(angle)]);
    order.push(name);
    bonds.push({
      a: order.indexOf(from),
      b: order.length - 1,
      order: bond,
      aromatic: isAromatic(from, name),
    });
  }
  for (const [a, b, bond = 1] of options.close ?? []) {
    bonds.push({
      a: order.indexOf(a),
      b: order.indexOf(b),
      order: bond,
      aromatic: isAromatic(a, b),
    });
  }
  return {
    atoms: order.map((name) => ({
      name,
      element: /^(N|O|S)/.test(name) ? name.charAt(0) : 'C',
      charge: options.charges?.[name] ?? ENDS[name]?.charge ?? 0,
      hydrogens: options.hydrogens?.[name] ?? ENDS[name]?.hydrogens ?? 0,
      at: places.get(name)!,
    })),
    bonds,
    rings: (options.rings ?? []).map((ring) => ring.map((name) => order.indexOf(name))),
  };
}

/** Every amino acid has these; the side chain hangs below CA. */
const BACKBONE: readonly Step[] = [
  ['CA', 'N', -1],
  ['C', 'CA', 1],
  ['O', 'C', 3, 2],
  ['OXT', 'C', -1],
];

/** Down from CB, zig-zagging: -3 is straight down, then left and right of it. */
const side = (steps: readonly Step[]): readonly Step[] => [...BACKBONE, ...steps];

const CB: Step = ['CB', 'CA', -3];
/**
 * A six-membered ring hanging below an atom, named from the first of its two branches. Its double
 * bonds alternate, and the third is the one that closes it.
 */
const ring6 = (
  root: string,
  [one, two, three, four, five]: readonly [string, string, string, string, string],
): readonly Step[] => [
  [one, root, -5],
  [two, root, -1, 2],
  [three, one, -3, 2],
  [four, two, -3],
  [five, three, -1],
];

/** The same for five, which leaves the bond at the bottom to close. The orders are of its bonds. */
const ring5 = (
  root: string,
  [left, right, lowLeft, lowRight]: readonly [string, string, string, string],
  order: { readonly left: number; readonly right: number; readonly low: number },
): readonly Step[] => [
  [left, root, -4.8, order.left],
  [right, root, -1.2, order.right],
  [lowLeft, left, -2.4],
  [lowRight, right, -3.6, order.low],
];

const AMINO_ACIDS: readonly AminoAcid[] = [
  {
    component: 'GLY',
    code: 'G',
    short: 'Gly',
    name: 'Glycine',
    group: 'nonpolar',
    weight: 57.05,
    pKa: null,
    hydropathy: -0.4,
    note: 'Only a hydrogen, so the backbone can turn where no other residue could. Common in tight turns and in collagen, where every third residue is glycine.',
    drawing: sketch([...BACKBONE], { hydrogens: { CA: 2 } }),
  },
  {
    component: 'ALA',
    code: 'A',
    short: 'Ala',
    name: 'Alanine',
    group: 'nonpolar',
    weight: 71.08,
    pKa: null,
    hydropathy: 1.8,
    note: 'The smallest side chain after glycine. It favours helices and is the usual stand-in when a side chain is removed by mutation.',
    drawing: sketch(side([CB]), { hydrogens: { CB: 3 } }),
  },
  {
    component: 'VAL',
    code: 'V',
    short: 'Val',
    name: 'Valine',
    group: 'nonpolar',
    weight: 99.13,
    pKa: null,
    hydropathy: 4.2,
    note: 'Branched right at CB, which crowds the backbone and favours strands over helices.',
    drawing: sketch(side([CB, ['CG1', 'CB', -5], ['CG2', 'CB', -1]]), {
      hydrogens: { CG1: 3, CG2: 3 },
    }),
  },
  {
    component: 'LEU',
    code: 'L',
    short: 'Leu',
    name: 'Leucine',
    group: 'nonpolar',
    weight: 113.16,
    pKa: null,
    hydropathy: 3.8,
    note: 'The most common amino acid in proteins, and a mainstay of greasy cores and of the leucine zipper.',
    drawing: sketch(side([CB, ['CG', 'CB', -4], ['CD1', 'CG', -6], ['CD2', 'CG', -2]]), {
      hydrogens: { CD1: 3, CD2: 3 },
    }),
  },
  {
    component: 'ILE',
    code: 'I',
    short: 'Ile',
    name: 'Isoleucine',
    group: 'nonpolar',
    weight: 113.16,
    pKa: null,
    hydropathy: 4.5,
    note: 'The most water-shy of all. Like valine it branches at CB, and it has a second chiral centre there.',
    drawing: sketch(side([CB, ['CG1', 'CB', -5], ['CG2', 'CB', -1], ['CD1', 'CG1', -3]]), {
      hydrogens: { CG2: 3, CD1: 3 },
    }),
  },
  {
    component: 'MET',
    code: 'M',
    short: 'Met',
    name: 'Methionine',
    group: 'nonpolar',
    weight: 131.19,
    pKa: null,
    hydropathy: 1.9,
    note: 'Its sulfur sits inside the chain, which makes it floppy and greasy. Every protein starts with one, and it is easily oxidised.',
    drawing: sketch(side([CB, ['CG', 'CB', -4], ['SD', 'CG', -2], ['CE', 'SD', -4]]), {
      hydrogens: { CE: 3 },
    }),
  },
  {
    component: 'PRO',
    code: 'P',
    short: 'Pro',
    name: 'Proline',
    group: 'nonpolar',
    weight: 97.12,
    pKa: null,
    hydropathy: -1.6,
    note: 'Its side chain loops back to its own nitrogen, so it has no amide hydrogen to donate and the backbone can barely turn. It breaks helices and makes the kinks in collagen.',
    drawing: sketch(
      side([
        // A five-membered ring turns by 72° at each atom, which is 2.4 of these steps.
        ['CB', 'CA', -3.4],
        ['CG', 'CB', -5.8],
        ['CD', 'CG', -8.2],
      ]),
      { close: [['CD', 'N']], rings: [['N', 'CA', 'CB', 'CG', 'CD']], hydrogens: { N: 2 } },
    ),
  },
  {
    component: 'PHE',
    code: 'F',
    short: 'Phe',
    name: 'Phenylalanine',
    group: 'aromatic',
    weight: 147.18,
    pKa: null,
    hydropathy: 2.8,
    note: 'A flat greasy ring. Rings like this stack on each other and sit face-on against positive side chains.',
    drawing: sketch(
      side([CB, ['CG', 'CB', -3], ...ring6('CG', ['CD1', 'CD2', 'CE1', 'CE2', 'CZ'])]),
      {
        close: [['CZ', 'CE2', 2]],
        rings: [['CG', 'CD1', 'CE1', 'CZ', 'CE2', 'CD2']],
        aromatic: ['CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ'],
      },
    ),
  },
  {
    component: 'TYR',
    code: 'Y',
    short: 'Tyr',
    name: 'Tyrosine',
    group: 'aromatic',
    weight: 163.18,
    pKa: 10.07,
    hydropathy: -1.3,
    note: 'Phenylalanine with an −OH, which can donate and accept hydrogen bonds and take a phosphate. Its ring absorbs the light that protein concentrations are measured by.',
    drawing: sketch(
      side([
        CB,
        ['CG', 'CB', -3],
        ...ring6('CG', ['CD1', 'CD2', 'CE1', 'CE2', 'CZ']),
        ['OH', 'CZ', -3],
      ]),
      {
        close: [['CZ', 'CE2', 2]],
        rings: [['CG', 'CD1', 'CE1', 'CZ', 'CE2', 'CD2']],
        aromatic: ['CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ'],
        hydrogens: { OH: 1 },
      },
    ),
  },
  {
    component: 'TRP',
    code: 'W',
    short: 'Trp',
    name: 'Tryptophan',
    group: 'aromatic',
    weight: 186.21,
    pKa: null,
    hydropathy: -0.9,
    note: 'The largest side chain: two rings fused, with an N−H that donates a hydrogen bond. It is rare, and often found where a membrane meets water.',
    drawing: sketch(
      side([
        CB,
        ['CG', 'CB', -3],
        ...ring5('CG', ['CD1', 'CD2', 'NE1', 'CE2'], { left: 2, right: 1, low: 2 }),
        // The second ring lies on the bond between CD2 and CE2, tilted as that is.
        ['CE3', 'CD2', 0.4],
        ['CZ2', 'CE2', -1.6],
        ['CZ3', 'CE3', -1.6, 2],
        ['CH2', 'CZ3', -3.6],
      ]),
      {
        close: [
          ['NE1', 'CE2'],
          ['CZ2', 'CH2', 2],
        ],
        rings: [
          ['CG', 'CD1', 'NE1', 'CE2', 'CD2'],
          ['CD2', 'CE2', 'CZ2', 'CH2', 'CZ3', 'CE3'],
        ],
        aromatic: ['CG', 'CD1', 'NE1', 'CE2', 'CD2', 'CE3', 'CZ2', 'CZ3', 'CH2'],
        hydrogens: { NE1: 1 },
      },
    ),
  },
  {
    component: 'SER',
    code: 'S',
    short: 'Ser',
    name: 'Serine',
    group: 'polar',
    weight: 87.08,
    pKa: null,
    hydropathy: -0.8,
    note: 'A short −OH. In serine proteases such as chymotrypsin, one serine does the cutting.',
    drawing: sketch(side([CB, ['OG', 'CB', -4]]), { hydrogens: { OG: 1 } }),
  },
  {
    component: 'THR',
    code: 'T',
    short: 'Thr',
    name: 'Threonine',
    group: 'polar',
    weight: 101.11,
    pKa: null,
    hydropathy: -0.7,
    note: 'An −OH and a methyl on the same carbon, so it is both polar and bulky. A common place for sugars and phosphate.',
    drawing: sketch(side([CB, ['OG1', 'CB', -5], ['CG2', 'CB', -1]]), {
      hydrogens: { OG1: 1, CG2: 3 },
    }),
  },
  {
    component: 'CYS',
    code: 'C',
    short: 'Cys',
    name: 'Cysteine',
    group: 'polar',
    weight: 103.14,
    pKa: 8.18,
    hydropathy: 2.5,
    note: 'Its −SH joins with another cysteine to make a disulfide bond, which pins a fold together. It also holds metals, as in zinc fingers.',
    drawing: sketch(side([CB, ['SG', 'CB', -4]]), { hydrogens: { SG: 1 } }),
  },
  {
    component: 'ASN',
    code: 'N',
    short: 'Asn',
    name: 'Asparagine',
    group: 'polar',
    weight: 114.1,
    pKa: null,
    hydropathy: -3.5,
    note: 'An amide: it both donates and accepts hydrogen bonds. It is where N-linked sugars are attached.',
    drawing: sketch(side([CB, ['CG', 'CB', -4], ['OD1', 'CG', -6, 2], ['ND2', 'CG', -2]]), {
      hydrogens: { ND2: 2 },
    }),
  },
  {
    component: 'GLN',
    code: 'Q',
    short: 'Gln',
    name: 'Glutamine',
    group: 'polar',
    weight: 128.13,
    pKa: null,
    hydropathy: -3.5,
    note: 'Asparagine with one more carbon, so its amide reaches further. Long runs of glutamine cause several diseases of the nervous system.',
    drawing: sketch(
      side([CB, ['CG', 'CB', -4], ['CD', 'CG', -2], ['OE1', 'CD', -4, 2], ['NE2', 'CD', 0]]),
      { hydrogens: { NE2: 2 } },
    ),
  },
  {
    component: 'ASP',
    code: 'D',
    short: 'Asp',
    name: 'Aspartate',
    group: 'acidic',
    weight: 115.09,
    pKa: 3.65,
    hydropathy: -3.5,
    note: 'A short carboxylate, negative at pH 7. It binds metals, holds positive side chains, and is a general base in many enzymes.',
    drawing: sketch(side([CB, ['CG', 'CB', -4], ['OD1', 'CG', -6, 2], ['OD2', 'CG', -2]]), {
      charges: { OD2: -1 },
    }),
  },
  {
    component: 'GLU',
    code: 'E',
    short: 'Glu',
    name: 'Glutamate',
    group: 'acidic',
    weight: 129.12,
    pKa: 4.25,
    hydropathy: -3.5,
    note: 'Aspartate with one more carbon. It is the commonest residue on protein surfaces, and the brain’s main excitatory messenger.',
    drawing: sketch(
      side([CB, ['CG', 'CB', -4], ['CD', 'CG', -2], ['OE1', 'CD', -4, 2], ['OE2', 'CD', 0]]),
      { charges: { OE2: -1 } },
    ),
  },
  {
    component: 'LYS',
    code: 'K',
    short: 'Lys',
    name: 'Lysine',
    group: 'basic',
    weight: 128.17,
    pKa: 10.53,
    hydropathy: -3.9,
    note: 'A long arm ending in −NH₃⁺. It grips DNA and other negative surfaces, and it is what acetyl and methyl groups are added to on histones.',
    drawing: sketch(
      side([CB, ['CG', 'CB', -4], ['CD', 'CG', -2], ['CE', 'CD', -4], ['NZ', 'CE', -2]]),
      { charges: { NZ: 1 }, hydrogens: { NZ: 3 } },
    ),
  },
  {
    component: 'ARG',
    code: 'R',
    short: 'Arg',
    name: 'Arginine',
    group: 'basic',
    weight: 156.19,
    pKa: 12.48,
    hydropathy: -4.5,
    note: 'Its guanidinium group spreads one positive charge over three nitrogens, so it stays charged everywhere and can make two hydrogen bonds at once.',
    drawing: sketch(
      side([
        CB,
        ['CG', 'CB', -4],
        ['CD', 'CG', -2],
        ['NE', 'CD', -4],
        ['CZ', 'NE', -2],
        ['NH1', 'CZ', -4, 2],
        ['NH2', 'CZ', 0],
      ]),
      { charges: { NH1: 1 }, hydrogens: { NE: 1, NH1: 2, NH2: 2 } },
    ),
  },
  {
    component: 'HIS',
    code: 'H',
    short: 'His',
    name: 'Histidine',
    group: 'basic',
    weight: 137.14,
    pKa: 6.0,
    hydropathy: -3.2,
    note: 'Its ring takes up and gives back a proton near pH 7, so it can act as acid, as base, or as a metal’s ligand. The heme iron of haemoglobin hangs from one.',
    drawing: sketch(
      side([
        CB,
        ['CG', 'CB', -3],
        ...ring5('CG', ['ND1', 'CD2', 'CE1', 'NE2'], { left: 1, right: 2, low: 1 }),
      ]),
      {
        close: [['CE1', 'NE2', 2]],
        rings: [['CG', 'ND1', 'CE1', 'NE2', 'CD2']],
        aromatic: ['CG', 'ND1', 'CD2', 'CE1', 'NE2'],
        hydrogens: { ND1: 1 },
      },
    ),
  },
];

export const aminoAcids = (): readonly AminoAcid[] => AMINO_ACIDS;

export function aminoAcid(component: string): AminoAcid | null {
  const wanted = component.toUpperCase();
  return AMINO_ACIDS.find((one) => one.component === wanted) ?? null;
}

/** The chart, group by group, in the order a textbook has them. */
export function aminoAcidsByGroup(): readonly {
  readonly group: AminoAcidGroup;
  readonly members: readonly AminoAcid[];
}[] {
  return AMINO_ACID_GROUPS.map((group) => ({
    group,
    members: AMINO_ACIDS.filter((one) => one.group === group),
  }));
}
