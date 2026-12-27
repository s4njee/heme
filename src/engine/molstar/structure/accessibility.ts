import { assignRadiusForHeavyAtoms } from 'molstar/lib/mol-model-props/computed/accessible-surface-area/shrake-rupley/radii';
import {
  MaxAsa,
  VdWLookup,
} from 'molstar/lib/mol-model-props/computed/accessible-surface-area/shrake-rupley/common';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { type Structure, StructureProperties as Props } from 'molstar/lib/mol-model/structure';
import type { AreaJob } from './area';
import { isPolymerProtein, parentOf } from './residues';
import { locationOf, type ResidueAtoms } from './residue-list';
import { firstAlternates } from './valence';

/** Of water, in ångströms. */
const PROBE = 1.4;

const known = new WeakMap<Structure, Float32Array>();

/** Chothia's radii (1976), which count hydrogens in with what holds them. 0 for water. */
function radiiOf(structure: Structure): Float32Array {
  const before = known.get(structure);
  if (before) return before;
  const types = new Int8Array(structure.elementCount);
  assignRadiusForHeavyAtoms({
    structure,
    atomRadiusType: types,
    serialResidueIndex: new Int32Array(structure.elementCount),
    nonPolymer: true,
    traceOnly: false,
  } as never);
  const radii = Float32Array.from(types, (type) => VdWLookup[type] ?? 0);
  known.set(structure, radii);
  return radii;
}

/** What to work out for some residues that have only each other around them. */
export function describeBalls(residues: readonly ResidueAtoms[]): {
  job: AreaJob;
  /** For each atom of the job, the place of its residue. */
  owners: Int32Array;
  atoms: Int32Array;
} {
  const positions: number[] = [];
  const radii: number[] = [];
  const owners: number[] = [];
  const all: number[] = [];
  const at = Vec3();
  residues.forEach(({ structure, unit, atoms }, place) => {
    const usual = radiiOf(structure);
    const first = firstOf(unit.model);
    for (const atom of atoms) {
      const radius = usual[structure.serialMapping.getSerialIndex(unit, atom)]!;
      if (radius === 0 || !first[atom]) continue;
      unit.conformation.position(atom, at);
      positions.push(at[0]!, at[1]!, at[2]!);
      radii.push(radius);
      owners.push(place);
      all.push(atom);
    }
  });
  return {
    job: { positions: Float32Array.from(positions), radii: Float32Array.from(radii), probe: PROBE },
    owners: Int32Array.from(owners),
    atoms: Int32Array.from(all),
  };
}

const alternates = new WeakMap<object, Uint8Array>();
function firstOf(model: ResidueAtoms['unit']['model']): Uint8Array {
  let flags = alternates.get(model);
  if (!flags) alternates.set(model, (flags = firstAlternates(model)));
  return flags;
}

export function sumByOwner(areas: ArrayLike<number>, owners: Int32Array, count: number): number[] {
  const sums = new Array<number>(count).fill(0);
  owners.forEach((owner, i) => void (sums[owner]! += areas[i]!));
  return sums;
}

/**
 * How much of a residue solvent reaches, compared with the most that was seen for its kind (Tien
 * et al., 2013). At the ends of chains it can be more than 1.
 */
export function relativeArea({ structure, unit, atoms }: ResidueAtoms, area: number) {
  const location = locationOf(structure, unit, atoms[0]!);
  if (!isPolymerProtein(location)) return null;
  const name = Props.atom.label_comp_id(location);
  const most = MaxAsa[parentOf(name) ?? name];
  return most === undefined ? null : area / most;
}
