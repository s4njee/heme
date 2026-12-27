import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Disulfide } from '../../types';
import { neighbours } from './measurements';
import type { ResidueAtoms } from './residue-list';

/** Ångströms between bonded sulfurs. Ideally it is 2.05, but models are less exact. */
const LONGEST = 2.5;

export interface Bridge extends Disulfide {
  /** The keys of both residues. */
  readonly keys: readonly [string, string];
}

/** The bonds between the sulfurs of cysteines. */
export function disulfidesIn(residues: readonly ResidueAtoms[]): Bridge[] {
  const sulfurs = residues.flatMap(({ key, ref, unit, atoms }, place) => {
    const names = unit.model.atomicHierarchy.atoms.label_atom_id;
    const find = (name: string) => {
      const atom = atoms.find((one) => names.value(one) === name);
      return atom === undefined ? null : unit.conformation.position(atom, Vec3());
    };
    const [at, carbon] = [find('SG'), find('CB')];
    return at && carbon ? [{ key, ref, place, at, carbon }] : [];
  });
  const near = neighbours(sulfurs, LONGEST);
  return sulfurs.flatMap((one) => {
    const [other] = near(one.at)
      .filter(({ place, at }) => place !== one.place && Vec3.distance(at, one.at) <= LONGEST)
      .sort((a, b) => Vec3.distance(a.at, one.at) - Vec3.distance(b.at, one.at));
    if (!other || other.place < one.place) return [];
    return [
      {
        keys: [one.key, other.key] as const,
        from: one.ref,
        to: other.ref,
        distance: Vec3.distance(one.at, other.at),
        dihedral: (Vec3.dihedralAngle(one.carbon, one.at, other.at, other.carbon) * 180) / Math.PI,
      },
    ];
  });
}
