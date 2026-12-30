import { VdwRadius } from 'molstar/lib/mol-model/structure/model/properties/atomic';
import {
  type ElementIndex,
  type Model,
  type Structure,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { BondType } from 'molstar/lib/mol-model/structure/model/types';
import type { PotentialJob } from './electrostatics';
import { isHydrogen } from './peculiarities';
import { isPolymerProtein, residueSize } from './residues';

/** Of ions, by component id. */
const IONS: Readonly<Record<string, number>> = {
  ...of(1, 'NA K LI RB CS CU1 AG'),
  ...of(2, 'MG CA ZN MN FE2 CO NI CU CD HG SR BA'),
  ...of(3, 'FE AL YB GD TB'),
  ...of(-1, 'CL BR IOD F'),
};

function of(charge: number, names: string): Record<string, number> {
  return Object.fromEntries(names.split(' ').map((name) => [name, charge]));
}

/** Which atom of which model each potential is for. */
export type Wanted = readonly { readonly model: Model; readonly atom: ElementIndex }[];

/**
 * What decides the potential around `structure`: where its atoms and its charged groups are.
 * Assemblies repeat atoms, whose colour is that of their first copy.
 */
export function describeCharges(structure: Structure): { job: PotentialJob; wanted: Wanted } {
  const first: Unit.Atomic[] = [];
  const copies: Unit.Atomic[] = [];
  const seen = new Map<Model, Uint8Array>();
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    let flags = seen.get(unit.model);
    if (!flags) {
      seen.set(unit.model, (flags = new Uint8Array(unit.model.atomicHierarchy.atoms._rowCount)));
    }
    const isCopy = flags[unit.elements[0]!] === 1;
    for (let i = 0; i < unit.elements.length; i++) flags[unit.elements[i]!] = 1;
    (isCopy ? copies : first).push(unit);
  }

  const [x, y, z, radius, charges]: number[][] = [[], [], [], [], []];
  const wanted: { model: Model; atom: ElementIndex }[] = [];
  const location = StructureElement.Location.create(structure);
  for (const [units, isWanted] of [
    [first, true],
    [copies, false],
  ] as const) {
    for (const unit of units) {
      location.unit = unit;
      const { conformation, elements, model } = unit;
      for (let i = 0; i < elements.length; i++) {
        const atom = (location.element = elements[i]!);
        if (Props.entity.type(location) === 'water') continue;
        const element = Props.atom.type_symbol(location);
        if (isWanted) wanted.push({ model, atom });
        x!.push(conformation.x(atom));
        y!.push(conformation.y(atom));
        z!.push(conformation.z(atom));
        radius!.push(VdwRadius(element));
        const charge = isHydrogen(String(element)) ? 0 : chargeOf(location, unit, i);
        // An atom that was seen in two places counts in part in each.
        const share = Props.atom.label_alt_id(location) ? Props.atom.occupancy(location) : 1;
        if (charge * share !== 0) {
          charges!.push(x!.at(-1)!, y!.at(-1)!, z!.at(-1)!, charge * share);
        }
      }
    }
  }
  return {
    job: {
      x: Float32Array.from(x!),
      y: Float32Array.from(y!),
      z: Float32Array.from(z!),
      radius: Float32Array.from(radius!),
      charges: Float32Array.from(charges!),
      wanted: wanted.length,
    },
    wanted,
  };
}

/** The atoms and charges of several structures that lie in the same space. */
export function joinCharges(jobs: readonly PotentialJob[]): Omit<PotentialJob, 'wanted'> {
  const joined = (column: 'x' | 'y' | 'z' | 'radius' | 'charges') => {
    const all = new Float32Array(jobs.reduce((sum, job) => sum + job[column].length, 0));
    let at = 0;
    for (const job of jobs) {
      all.set(job[column], at);
      at += job[column].length;
    }
    return all;
  };
  const [x, y, z] = [joined('x'), joined('y'), joined('z')];
  return { x, y, z, radius: joined('radius'), charges: joined('charges') };
}

/** The formal charge at pH 7 that sits on an atom, or its share of a group's. */
function chargeOf(location: StructureElement.Location, unit: Unit.Atomic, index: number): number {
  const name = Props.atom.label_atom_id(location);
  const component = Props.atom.label_comp_id(location);
  if (isPolymerProtein(location)) {
    if (component === 'LYS' && name === 'NZ') return 1;
    if (component === 'ARG' && (name === 'NH1' || name === 'NH2')) return 0.5;
    if (name === 'N' && Props.residue.label_seq_id(location) === 1) {
      return heavyNeighbors(unit, index).length === 1 ? 1 : 0;
    }
  } else if (Props.entity.type(location) === 'non-polymer' && residueSize(location) === 1) {
    const known = IONS[component];
    if (known !== undefined) return known;
  }
  switch (elementAt(unit, index)) {
    // One for each phosphate, whether it is in a nucleic acid, a ligand or a side chain.
    case 'P':
      return -1;
    case 'S':
      return Math.min(0, 2 - heavyNeighbors(unit, index).filter((i) => isEnd(unit, i)).length);
    case 'O': {
      // Half of a carboxylate: aspartate, glutamate, the end of a chain, or a ligand's.
      const [carbon, ...others] = heavyNeighbors(unit, index);
      if (carbon === undefined || others.length > 0 || elementAt(unit, carbon) !== 'C') return 0;
      const around = heavyNeighbors(unit, carbon);
      const ends = around.filter((i) => elementAt(unit, i) === 'O' && isEnd(unit, i));
      return ends.length === 2 && around.length <= 3 ? -0.5 : 0;
    }
    default:
      return 0;
  }
}

function elementAt(unit: Unit.Atomic, index: number): string {
  const { type_symbol: elements } = unit.model.atomicHierarchy.atoms;
  return String(elements.value(unit.elements[index]!)).toUpperCase();
}

const isEnd = (unit: Unit.Atomic, index: number) =>
  elementAt(unit, index) === 'O' && heavyNeighbors(unit, index).length === 1;

/** Atoms other than hydrogens at the other end of covalent bonds. */
function heavyNeighbors(unit: Unit.Atomic, index: number): number[] {
  const { offset, b, edgeProps } = unit.bonds;
  const found: number[] = [];
  for (let edge = offset[index]!; edge < offset[index + 1]!; edge++) {
    const other = b[edge]!;
    if (!BondType.isCovalent(edgeProps.flags[edge]!)) continue;
    if (!isHydrogen(elementAt(unit, other))) found.push(other);
  }
  return found;
}
