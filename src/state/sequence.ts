import type { ComparisonSummary, ResidueRef, SequenceChain, SequenceResidue } from '../engine';

/** Letters, names of residues, a bar for each chain, or the chains that were aligned. */
export type SequenceMode = 'one' | 'three' | 'chains' | 'aligned';

/** Where the residues of a chain are in its row, in pixels. */
export interface Layout {
  readonly starts: Float64Array;
  readonly widths: Float64Array;
  readonly width: number;
}

const LETTER = 10;
const NAME = 32;
/** Of names of ligands, which can have up to five characters. */
const CHARACTER = 8;
const PADDING = 8;
const GAP = 4;

export function layOut({ residues, polymer }: SequenceChain, mode: 'one' | 'three'): Layout {
  const starts = new Float64Array(residues.length);
  const widths = new Float64Array(residues.length);
  let x = 0;
  residues.forEach(({ name }, i) => {
    const inPolymer = i < polymer;
    // Ligands stand apart from the chain, and from each other.
    if (!inPolymer && i > 0) x += i === polymer ? 3 * GAP : GAP;
    starts[i] = x;
    widths[i] = inPolymer
      ? mode === 'one'
        ? LETTER
        : NAME
      : Math.max(3, name.length) * CHARACTER + PADDING;
    x += widths[i]!;
  });
  return { starts, widths, width: x };
}

/** A chain next to the one that it was aligned with. */
export interface AlignedChain {
  readonly object: string;
  readonly chain: SequenceChain;
  /** With room where the other chain has residues that this one lacks. */
  readonly layout: Layout;
  readonly gaps: readonly { readonly left: number; readonly right: number }[];
  /** 1 for each residue that is the same in both. */
  readonly identical: Uint8Array;
  /** Whether it is the first of the two. */
  readonly isFirst: boolean;
}

/** Two rows for each pair of chains that were aligned: what stayed, and below it what moved. */
export function alignChains(
  { mobile, target, pairs }: Pick<ComparisonSummary, 'mobile' | 'target' | 'pairs'>,
  chainsOf: (object: string) => readonly SequenceChain[],
): AlignedChain[] {
  const [above, below] = [chainsOf(target), chainsOf(mobile)];
  const [inTarget, inMobile] = [placesByAtom(above), placesByAtom(below)];
  const found = new Map<string, Match[]>();
  for (const { target: still, mobile: moving, identical } of pairs) {
    const [a, b] = [inTarget(still), inMobile(moving)];
    if (!a || !b) continue;
    const key = `${a.chain}/${b.chain}`;
    let list = found.get(key);
    if (!list) found.set(key, (list = []));
    const last = list.at(-1);
    // The copies of an assembly have the same sequence, which is listed once.
    if (last && (a.place <= last.a || b.place <= last.b)) continue;
    list.push({ a: a.place, b: b.place, identical });
  }
  // A chain can touch several others in the alignment. It goes with the one it shares most with.
  const taken = new Set<string>();
  const rows: { at: number; chains: AlignedChain[] }[] = [];
  for (const [key, matches] of [...found].sort(([, a], [, b]) => b.length - a.length)) {
    const [a, b] = key.split('/').map(Number) as [number, number];
    if (taken.has(`a${a}`) || taken.has(`b${b}`)) continue;
    taken.add(`a${a}`).add(`b${b}`);
    const [first, second] = [above[a]!, below[b]!];
    const { columns, places } = columnsFor(first.polymer, second.polymer, matches);
    const row = (object: string, chain: SequenceChain, side: 0 | 1): AlignedChain => {
      const identical = new Uint8Array(chain.residues.length);
      for (const match of matches) {
        if (match.identical) identical[side === 0 ? match.a : match.b] = 1;
      }
      const at = places[side];
      return { object, chain, identical, isFirst: side === 0, ...spread(chain, at, columns) };
    };
    rows.push({ at: a, chains: [row(target, first, 0), row(mobile, second, 1)] });
  }
  return rows.sort((one, other) => one.at - other.at).flatMap(({ chains }) => chains);
}

interface Match {
  readonly a: number;
  readonly b: number;
  readonly identical: boolean;
}

function placesByAtom(chains: readonly SequenceChain[]) {
  const places = new Map<string, { chain: number; place: number }>();
  chains.forEach(({ id, residues, polymer }, chain) => {
    residues.slice(0, polymer).forEach(({ start }, place) => {
      if (start >= 0) places.set(`${id}/${start}`, { chain, place });
    });
  });
  return ({ chain, atom }: ResidueRef) => places.get(`${chain}/${atom}`);
}

/** Which column each residue is in. Those without a partner have one of their own. */
function columnsFor(first: number, second: number, matches: readonly Match[]) {
  const places = [new Int32Array(first), new Int32Array(second)] as const;
  let [a, b, columns] = [0, 0, 0];
  const fill = (toA: number, toB: number) => {
    while (a < toA) places[0][a++] = columns++;
    while (b < toB) places[1][b++] = columns++;
  };
  for (const match of matches) {
    fill(match.a, match.b);
    places[0][a++] = columns;
    places[1][b++] = columns++;
  }
  fill(first, second);
  return { columns, places };
}

/** Letters at their columns, with the ligands after the end. */
function spread(chain: SequenceChain, at: Int32Array, columns: number) {
  const { starts, widths, width } = layOut(chain, 'one');
  const shift = (columns - chain.polymer) * LETTER;
  const gaps: { left: number; right: number }[] = [];
  let next = 0;
  const skipTo = (column: number) => {
    if (column > next) gaps.push({ left: next * LETTER, right: column * LETTER });
  };
  starts.forEach((start, i) => {
    if (i >= chain.polymer) {
      starts[i] = start + shift;
      return;
    }
    skipTo(at[i]!);
    starts[i] = at[i]! * LETTER;
    next = at[i]! + 1;
  });
  skipTo(columns);
  return { layout: { starts, widths, width: width + shift }, gaps };
}

/** The polymer alone, with `width` pixels for `longest` residues. */
export function layOutBar({ polymer }: SequenceChain, longest: number, width: number): Layout {
  const each = longest > 0 ? width / longest : 0;
  const starts = Float64Array.from({ length: polymer }, (_, i) => i * each);
  return { starts, widths: new Float64Array(polymer).fill(each), width: polymer * each };
}

/** The residue at `x`, or -1 if there is none. With `nearest`, the closest one to its left. */
export function residueAt({ starts, widths }: Layout, x: number, nearest = false): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (starts[middle]! <= x) low = middle + 1;
    else high = middle;
  }
  const i = low - 1;
  if (nearest) return starts.length === 0 ? -1 : Math.max(0, i);
  return i >= 0 && x < starts[i]! + widths[i]! ? i : -1;
}

/** Whether to write a residue's number over it: every tenth, and the first. */
export function isNumbered({ residues, polymer }: SequenceChain, i: number): boolean {
  if (i >= polymer) return true;
  const isTenth = (residue: SequenceResidue | undefined) => /^-?\d*0$/.test(residue?.number ?? '');
  if (i > 0) return isTenth(residues[i]);
  // Its number would run into the next one.
  return isTenth(residues[0]) || !residues.slice(1, 4).some(isTenth);
}

export interface Range {
  readonly from: number;
  /** The last one, not the one after it. */
  readonly to: number;
}

/** A regular expression for what was typed, or null if it isn't one. */
export function motifFor(text: string): RegExp | null {
  try {
    return new RegExp(text.replace(/\s+/g, ''), 'gi');
  } catch {
    return null;
  }
}

/** Where a chain's one-letter codes match. Matches can overlap, but none is inside another. */
export function findMotif({ residues, polymer }: SequenceChain, motif: RegExp): Range[] {
  const text = residues
    .slice(0, polymer)
    .map(({ code }) => code)
    .join('');
  const found: Range[] = [];
  let end = 0;
  motif.lastIndex = 0;
  for (let match = motif.exec(text); match; match = motif.exec(text)) {
    const { index } = match;
    const { length } = match[0];
    if (length > 0 && index + length > end) {
      end = index + length;
      found.push({ from: index, to: end - 1 });
    }
    motif.lastIndex = index + 1;
  }
  return found;
}

const FASTA_LINE = 80;

/** All that was studied, also what couldn't be seen, since that is what searches work best with. */
export function toFasta(object: string, chain: SequenceChain): string {
  const letters = chain.residues.slice(0, chain.polymer).map(({ code }) => code);
  const lines = letters.join('').match(new RegExp(`.{1,${FASTA_LINE}}`, 'g')) ?? [];
  const title = `>${object}_${chain.id} ${chain.description}`.trimEnd();
  return `${[title, ...lines].join('\n')}\n`;
}
