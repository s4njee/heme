import type { ResidueSummary } from '../engine/types';

/** Average masses in proteins, in daltons: of what is left of an amino acid without its water. */
const AMINO_ACIDS: Readonly<Record<string, number>> = {
  A: 71.0788,
  R: 156.1875,
  N: 114.1038,
  D: 115.0886,
  C: 103.1388,
  Q: 128.1307,
  E: 129.1155,
  G: 57.0519,
  H: 137.1411,
  I: 113.1594,
  L: 113.1594,
  K: 128.1741,
  M: 131.1926,
  F: 147.1766,
  P: 97.1167,
  S: 87.0782,
  T: 101.1051,
  W: 186.2132,
  Y: 163.176,
  V: 99.1326,
};
/** The same for nucleotides, with one phosphate each. */
const DNA: Readonly<Record<string, number>> = { A: 313.21, C: 289.18, G: 329.21, T: 304.2 };
const RNA: Readonly<Record<string, number>> = { A: 329.21, C: 305.18, G: 345.21, U: 306.17 };

const WATER = 18.0153;
const HYDROGEN = 1.00794;
/** A strand has a water more, and no phosphate at the end that comes first. */
const STRAND = WATER - 79.98;

/** As ExPASy's ProtParam has them, from Bjellqvist et al. (1993), so that both give the same. */
const PK = {
  start: { usual: 7.7, A: 7.59, M: 7, S: 6.93, P: 8.36, T: 6.82, V: 7.44, E: 7.7 },
  end: 3.55,
  positive: { K: 10, R: 12, H: 5.98 },
  negative: { D: 4.05, E: 4.45, C: 9, Y: 10 },
} as const;

export interface Composition {
  readonly residues: number;
  /** By one-letter code, most common first. */
  readonly counts: readonly {
    readonly code: string;
    readonly name: string;
    readonly count: number;
  }[];
  /** Chains, or parts of them. */
  readonly chains: number;
  /** In daltons. */
  readonly weight: number;
  /** Of proteins at pH 7, with a negative charge for each phosphate of nucleic acids. */
  readonly charge: number;
  /** The pH without a charge. Null when there is nucleic acid, or nothing that can be charged. */
  readonly isoelectric: number | null;
  /** Residues that weigh something unknown, and aren't counted in the weight. */
  readonly unknown: number;
  /** Bonds between cysteines, each of which takes two hydrogens away. */
  readonly bridges: number;
}

interface Chain {
  readonly first: string;
  /** How many there are of each that can be charged. */
  readonly counts: ReadonlyMap<string, number>;
}

/** What a selection consists of, going by the residues that were seen. */
export function compositionOf(residues: readonly ResidueSummary[]): Composition | null {
  const polymer = residues.filter(({ molecule }) => /^(protein|dna|rna)$/.test(molecule));
  if (polymer.length === 0) return null;
  const chains = new Map<string, ResidueSummary[]>();
  for (const residue of polymer) {
    const { object, copy, chain, molecule } = residue;
    const key = JSON.stringify([object, copy, chain, molecule === 'protein']);
    const list = chains.get(key);
    if (list) list.push(residue);
    else chains.set(key, [residue]);
  }

  const counts = new Map<string, { code: string; name: string; count: number }>();
  for (const { code, residueName, molecule } of polymer) {
    // The letters of nucleotides mean something else in proteins.
    const key = `${molecule === 'protein'}/${code}/${code === 'X' ? residueName : ''}`;
    const known = counts.get(key);
    if (known) known.count++;
    else counts.set(key, { code, name: residueName, count: 1 });
  }

  let weight = 0;
  let unknown = 0;
  let phosphates = 0;
  let bridged = 0;
  const proteins: Chain[] = [];
  for (const chain of chains.values()) {
    const { molecule } = chain[0]!;
    const masses = molecule === 'protein' ? AMINO_ACIDS : molecule === 'dna' ? DNA : RNA;
    weight += molecule === 'protein' ? WATER : STRAND;
    const charged = new Map<string, number>();
    for (const { code, bridged: bonded } of chain) {
      const mass = masses[code] ?? DNA[molecule === 'protein' ? '' : code];
      if (mass === undefined) unknown++;
      weight += mass ?? 0;
      if (bonded) bridged++;
      if (molecule === 'protein' && !bonded) charged.set(code, (charged.get(code) ?? 0) + 1);
    }
    if (molecule === 'protein') proteins.push({ first: chain[0]!.code, counts: charged });
    else phosphates += chain.length - 1;
  }
  weight -= bridged * HYDROGEN;
  return {
    residues: polymer.length,
    counts: [...counts.values()].sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)),
    chains: chains.size,
    weight,
    charge: chargeAt(7, proteins) - phosphates,
    isoelectric: phosphates > 0 || proteins.length === 0 ? null : isoelectricOf(proteins),
    unknown,
    bridges: Math.floor(bridged / 2),
  };
}

/** By the equation of Henderson and Hasselbalch, as if each group were alone in water. */
function chargeAt(ph: number, chains: readonly Chain[]): number {
  const positive = (pk: number) => 1 / (1 + 10 ** (ph - pk));
  const negative = (pk: number) => -1 / (1 + 10 ** (pk - ph));
  return chains.reduce((sum, { first, counts }) => {
    const start = PK.start[first as keyof typeof PK.start] ?? PK.start.usual;
    let charge = positive(start) + negative(PK.end);
    for (const [code, pk] of Object.entries(PK.positive)) {
      charge += (counts.get(code) ?? 0) * positive(pk);
    }
    for (const [code, pk] of Object.entries(PK.negative)) {
      charge += (counts.get(code) ?? 0) * negative(pk);
    }
    return sum + charge;
  }, 0);
}

function isoelectricOf(chains: readonly Chain[]): number {
  let [low, high] = [0, 14];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (chargeAt(middle, chains) > 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
