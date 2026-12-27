import type { Interaction, InteractionEnd, ResidueRef } from '../engine/types';

/** “HIS 87, chain A”, with the copy and object where they matter. */
export function describeResidue(residue: ResidueRef, withObject = false): string {
  const { residueName, residueNumber, chain, copy, object } = residue;
  return [
    `${residueName} ${residueNumber}`,
    chain && `chain ${chain}`,
    copy !== null && `copy ${copy}`,
    withObject && object,
  ]
    .filter(Boolean)
    .join(', ');
}

/** “A/HIS 87”, for small places. */
export function shortResidue({ residueName, residueNumber, chain }: ResidueRef): string {
  return `${chain ? `${chain}/` : ''}${residueName} ${residueNumber}`;
}

/** “NE2”, or “ring” and “group” for several atoms together. */
export function describeAtoms(end: InteractionEnd, kind: Interaction['kind']): string {
  if (end.atomNames.length === 1) return end.atomNames[0]!;
  return /^(pi_stacking|cation_pi)$/.test(kind) && end.atomNames.length > 4 ? 'ring' : 'group';
}

/** “Chain A and chain B”. */
export const joinTitles = (titles: readonly string[]): string =>
  titles.map((title, i) => (i === 0 ? title : title.replace(/^Chain /, 'chain '))).join(' and ');

/** Amino acids as in text, such as His; anything else as it is called. */
export const titled = (name: string): string =>
  /^(ALA|ARG|ASN|ASP|CYS|GLN|GLU|GLY|HIS|ILE|LEU|LYS|MET|PHE|PRO|SER|THR|TRP|TYR|VAL)$/.test(name)
    ? name.charAt(0) + name.slice(1).toLowerCase()
    : name;
