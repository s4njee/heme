import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { ResidueAtoms } from './residue-list';
import { isHydrogen } from './peculiarities';

/** Row by row, the distance of each residue to each other one, between heavy atoms. */
export function distancesBetween(
  residues: readonly ResidueAtoms[],
  between: 'trace' | 'closest',
): Float32Array {
  const count = residues.length;
  const distances = new Float32Array(count * count);
  const all = residues.map(({ unit, atoms }) => {
    const { type_symbol: symbols, label_atom_id: names } = unit.model.atomicHierarchy.atoms;
    const place = (atom: (typeof atoms)[number]) => unit.conformation.position(atom, Vec3());
    if (between === 'trace') {
      const trace = atoms.find((atom) => /^(CA|C4')$/.test(names.value(atom)));
      return [place(trace ?? atoms[0]!)];
    }
    const heavy = atoms.filter((atom) => !isHydrogen(String(symbols.value(atom))));
    return (heavy.length > 0 ? heavy : atoms).map(place);
  });
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      let least = Infinity;
      for (const a of all[i]!) {
        for (const b of all[j]!) least = Math.min(least, Vec3.squaredDistance(a, b));
      }
      distances[i * count + j] = distances[j * count + i] = Math.sqrt(least);
    }
  }
  return distances;
}
