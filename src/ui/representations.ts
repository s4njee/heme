import type { Representation } from '../engine';

/** Those that menus offer. The command line has a few more. */
export const DRAWN = [
  'cartoon',
  'sticks',
  'ball_and_stick',
  'spheres',
  'lines',
  'surface',
  'mesh',
  'dots',
] as const satisfies readonly Representation[];

export function labelOf(representation: string): string {
  if (representation === 'ball_and_stick') return 'Ball & stick';
  if (representation === 'cell') return 'Unit cell';
  return representation.charAt(0).toUpperCase() + representation.slice(1);
}
