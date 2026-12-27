import type { AtomInfo, Granularity } from '../engine/types';

type Picked = Pick<AtomInfo, 'object' | 'copy' | 'chain' | 'residueNumber' | 'atomName'> &
  Partial<Pick<AtomInfo, 'alternate'>>;

/** The selection expression a person would write for what they pointed at. */
export function expressionFor(atom: Picked, granularity: Granularity): string {
  if (granularity === 'object') return atom.object;
  const copy = atom.copy === null ? '' : ` and copy ${atom.copy}`;
  const chain = `${atom.object}${copy} and chain ${value(atom.chain)}`;
  if (granularity === 'chain' || !atom.residueNumber) return chain;
  const residue = `${chain} and resi ${atom.residueNumber.replace(/^-/, '\\-')}`;
  if (granularity === 'molecule') return `bymolecule (${residue})`;
  if (granularity === 'residue' || !atom.atomName) return residue;
  const alternate = atom.alternate ? ` and alt ${value(atom.alternate)}` : '';
  return `${residue} and name ${value(atom.atomName)}${alternate}`;
}

/** Quoted if the text would mean something else, or nothing, to the parser. */
export function value(text: string): string {
  const plain = /^[\p{L}\p{N}_][\p{L}\p{N}_'"]*$/u.test(text) && !/^(and|or|not)$/i.test(text);
  if (plain) return text;
  return text.includes('"') ? `'${text}'` : `"${text}"`;
}
