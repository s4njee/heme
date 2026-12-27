import type { SequenceChain, SequenceResidue } from '../engine/types';
import { value } from './pick';

/** From this many numbers in a row, a range is shorter to read than a list. */
const SHORTEST_RANGE = 3;

/**
 * The selection that a person would write for some residues of a chain, by their places in
 * `chain.residues`. Null if none of them has any atoms.
 */
export function expressionForResidues(
  object: string,
  chain: SequenceChain,
  chosen: Iterable<number>,
): string | null {
  const wanted = new Set(chosen);
  const seen = chain.residues.flatMap((residue, place) =>
    residue.kind === 'missing' ? [] : [{ residue, place, picked: wanted.has(place) }],
  );
  const [polymer, others] = [true, false].map((inside) =>
    seen.filter(({ place }) => place < chain.polymer === inside),
  ) as [typeof seen, typeof seen];
  const [some, more] = [polymer, others].map((all) => all.filter(({ picked }) => picked)) as [
    typeof seen,
    typeof seen,
  ];
  if (some.length + more.length === 0) return null;

  const { list, ranges } = numbersOf(polymer);
  // Waters and ligands of the chain can have numbers within a range.
  const residues = `${ranges ? 'polymer and ' : ''}resi ${list}`;
  const rest = `resi ${more.map(({ residue }) => written(residue)).join('+')}`;
  const parts = [
    ...(some.length === 0 ? [] : [some.length === polymer.length ? 'polymer' : residues]),
    ...(more.length === 0 ? [] : [rest]),
  ];
  const within = parts.length > 1 ? `(${parts.join(' or ')})` : parts[0]!;
  return `${object} and chain ${value(chain.id)} and ${within}`;
}

interface Choice {
  readonly residue: SequenceResidue;
  readonly picked: boolean;
}

function numbersOf(residues: readonly Choice[]): { list: string; ranges: boolean } {
  // Ranges go by number alone, so 52, 52A and 52B are all or none of them in one.
  const byNumber = new Map<number, Choice[]>();
  for (const choice of residues) {
    const number = parseInt(choice.residue.number, 10);
    const same = byNumber.get(number);
    if (same) same.push(choice);
    else byNumber.set(number, [choice]);
  }
  const items: string[] = [];
  let ranges = false;
  let run: number[] = [];
  const finish = () => {
    if (run.length >= SHORTEST_RANGE) {
      ranges = true;
      items.push(`${escaped(run[0]!)}-${escaped(run.at(-1)!)}`);
    } else {
      for (const number of run) {
        items.push(...byNumber.get(number)!.map(({ residue }) => written(residue)));
      }
    }
    run = [];
  };
  for (const number of [...byNumber.keys()].sort((a, b) => a - b)) {
    const same = byNumber.get(number)!;
    if (same.every(({ picked }) => picked)) run.push(number);
    else {
      finish();
      for (const { residue, picked } of same) if (picked) items.push(written(residue));
    }
  }
  finish();
  return { list: items.join('+'), ranges };
}

const escaped = (number: number) => String(number).replace(/^-/, '\\-');
const written = ({ number }: SequenceResidue) => number.replace(/^-/, '\\-');
