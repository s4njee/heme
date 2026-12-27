import {
  AtomGeometry,
  AtomGeometryAngles,
  calcAngles,
  calcPlaneAngle,
} from 'molstar/lib/mol-model-props/computed/chemistry/geometry';
import { bondCount } from 'molstar/lib/mol-model-props/computed/chemistry/util';
import {
  type Model,
  type Structure,
  type StructureElement,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { isMetal } from 'molstar/lib/mol-model/structure/model/properties/atomic/types';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import { valencesOf } from './valence';

/** Which atoms of a model can give a hydrogen to a hydrogen bond, or take one. */
export interface Polar {
  readonly donors: Uint8Array;
  readonly acceptors: Uint8Array;
  /** How the bonds of each atom point, which says where a hydrogen bond can go. */
  readonly geometry: Int8Array;
}

/** An atom of a structure that is drawn. */
export interface PolarAtom {
  readonly structure: Structure;
  readonly unit: Unit.Atomic;
  readonly index: StructureElement.UnitIndex;
}

/** Between the heavy atoms, in ångströms. Sulfur is larger, and its bonds are longer. */
export const FARTHEST = 3.5;
export const FARTHEST_FROM_SULFUR = 4.1;
/** Closer than that, they are alternatives of each other, or a mistake in the model. */
export const NEAREST = 2.2;

const DEGREE = Math.PI / 180;
/** How far a bond can be from its ideal direction, and a donor's from the plane of its group. */
const TOLERANCE = 45 * DEGREE;

const known = new WeakMap<Model, Polar>();

/**
 * Find the donors and acceptors, by the rules that Mol* has for its hydrogen bonds. Most files list
 * no hydrogens, so that comes from the bonds of each atom.
 */
export async function polarAtoms(ctx: RuntimeContext, model: Model): Promise<Polar> {
  const found = known.get(model);
  if (found) return found;
  const { atoms, residueAtomSegments } = model.atomicHierarchy;
  const count = atoms._rowCount;
  const polar = {
    donors: new Uint8Array(count),
    acceptors: new Uint8Array(count),
    geometry: new Int8Array(count).fill(AtomGeometry.Unknown),
  };
  const { structure, valences } = await valencesOf(ctx, model);
  for (const unit of structure.units) {
    const valence = valences.get(unit.id);
    if (!Unit.isAtomic(unit) || !valence) continue;
    for (let i = 0; i < unit.elements.length; i++) {
      const atom = unit.elements[i]!;
      const element = String(atoms.type_symbol.value(atom)).toUpperCase();
      if (!['N', 'O', 'S'].includes(element)) continue;
      const name = atoms.label_comp_id.value(atom);
      const index = i as StructureElement.UnitIndex;
      // Their free electrons go to the metal, as those of the nitrogens around a heme’s iron.
      if (element !== 'O' && holdsMetal(structure, unit, index)) continue;
      const geometry = valence.idealGeometry[i]!;
      polar.geometry[atom] = geometry;
      // Which nitrogen of a histidine has the hydrogen can’t be seen, so both can do either.
      if (element === 'N' && name === 'HIS' && unit.rings.elementRingIndices.has(index)) {
        polar.donors[atom] = polar.acceptors[atom] = 1;
        continue;
      }
      if (valence.totalH[i]! > 0) polar.donors[atom] = 1;
      if (element === 'O') polar.acceptors[atom] = 1;
      if (element === 'S') {
        const charged = atoms.pdbx_formal_charge.value(atom) === -1;
        if (name === 'CYS' || name === 'MET' || charged) polar.acceptors[atom] = 1;
      }
      if (element === 'N' && valence.charge[i]! < 1) {
        // It needs a pair of electrons that isn’t shared with its neighbours.
        const taken = bondCount(structure, unit, index) + valence.implicitH[i]!;
        const room: Partial<Record<AtomGeometry, number>> = {
          [AtomGeometry.Tetrahedral]: 4,
          [AtomGeometry.Trigonal]: 3,
          [AtomGeometry.Linear]: 2,
        };
        if (taken < (room[geometry as AtomGeometry] ?? 0)) polar.acceptors[atom] = 1;
      }
    }
  }
  // Atoms in other alternate locations are like those in the first one.
  const { offsets } = residueAtomSegments;
  for (let residue = 0; residue < offsets.length - 1; residue++) {
    const first = new Map<string, number>();
    for (let atom = offsets[residue]!; atom < offsets[residue + 1]!; atom++) {
      if (!atoms.label_alt_id.value(atom)) continue;
      const name = atoms.label_atom_id.value(atom);
      const same = first.get(name);
      if (same === undefined) {
        first.set(name, atom);
        continue;
      }
      polar.donors[atom] = polar.donors[same]!;
      polar.acceptors[atom] = polar.acceptors[same]!;
      polar.geometry[atom] = polar.geometry[same]!;
    }
  }
  known.set(model, polar);
  return polar;
}

export function holdsMetal(
  structure: Structure,
  unit: Unit.Atomic,
  index: StructureElement.UnitIndex,
): boolean {
  const isMetalAt = (other: Unit, i: number) =>
    Unit.isAtomic(other) &&
    isMetal(other.model.atomicHierarchy.atoms.type_symbol.value(other.elements[i]!));
  const { offset, b } = unit.bonds;
  for (let edge = offset[index]!; edge < offset[index + 1]!; edge++) {
    if (isMetalAt(unit, b[edge]!)) return true;
  }
  const { interUnitBonds, unitMap } = structure;
  return interUnitBonds.getEdgeIndices(index, unit.id).some((edge) => {
    const { unitB, indexB } = interUnitBonds.edges[edge]!;
    return isMetalAt(unitMap.get(unitB)!, indexB);
  });
}

const elementOf = ({ unit, index }: PolarAtom) => unit.elements[index]!;
const polarOf = ({ unit }: PolarAtom) => known.get(unit.model);

export function isPolar(atom: PolarAtom): boolean {
  const polar = polarOf(atom);
  const element = elementOf(atom);
  return !!polar && (polar.donors[element] === 1 || polar.acceptors[element] === 1);
}

/** Whether two atoms, whose models went through `polarAtoms`, can form a hydrogen bond. */
export function isContact(a: PolarAtom, b: PolarAtom, distance: number, cutoff?: number): boolean {
  const [one, other] = [polarOf(a), polarOf(b)];
  if (!one || !other || distance < NEAREST) return false;
  if (distance > (cutoff ?? farthest(a, b))) return false;
  if (sameResidue(a, b) || areAlternatives(a, b)) return false;
  const [i, j] = [elementOf(a), elementOf(b)];
  return (
    (one.donors[i] === 1 && other.acceptors[j] === 1 && canMeet(a, one, b, other)) ||
    (other.donors[j] === 1 && one.acceptors[i] === 1 && canMeet(b, other, a, one))
  );
}

function farthest(...atoms: readonly PolarAtom[]): number {
  const sulfur = atoms.some(
    (atom) =>
      String(atom.unit.model.atomicHierarchy.atoms.type_symbol.value(elementOf(atom))) === 'S',
  );
  return sulfur ? FARTHEST_FROM_SULFUR : FARTHEST;
}

function sameResidue(a: PolarAtom, b: PolarAtom): boolean {
  return (
    a.unit.model === b.unit.model &&
    a.unit.conformation.operator.name === b.unit.conformation.operator.name &&
    a.unit.residueIndex[elementOf(a)] === b.unit.residueIndex[elementOf(b)]
  );
}

/** Whether they are in different alternate locations, and so never there at the same time. */
function areAlternatives(a: PolarAtom, b: PolarAtom): boolean {
  if (a.unit.model !== b.unit.model) return false;
  const { label_alt_id: alternate } = a.unit.model.atomicHierarchy.atoms;
  const [one, other] = [alternate.value(elementOf(a)), alternate.value(elementOf(b))];
  return one !== '' && other !== '' && one !== other;
}

/** Whether each lies where the other one's hydrogen or free electrons are. */
function canMeet(donor: PolarAtom, from: Polar, acceptor: PolarAtom, to: Polar): boolean {
  const shapeOf = (polar: Polar, atom: PolarAtom) =>
    polar.geometry[elementOf(atom)] as AtomGeometry;
  const anglesAt = (a: PolarAtom, b: PolarAtom) =>
    calcAngles(a.structure, a.unit, a.index, b.unit, b.index)[0];
  const ideal = (shape: AtomGeometry) => AtomGeometryAngles.get(shape) || 120 * DEGREE;

  const giving = shapeOf(from, donor);
  const wanted = ideal(giving);
  if (anglesAt(donor, acceptor).some((angle) => Math.abs(wanted - angle) > TOLERANCE)) return false;
  if (giving === AtomGeometry.Trigonal) {
    const { structure, unit, index } = donor;
    const out = calcPlaneAngle(structure, unit, index, acceptor.unit, acceptor.index);
    if (out !== undefined && out > TOLERANCE) return false;
  }
  // Wide angles are fine here: the free electrons of an oxygen spread out.
  const taking = ideal(shapeOf(to, acceptor));
  return !anglesAt(acceptor, donor).some((angle) => taking - angle > TOLERANCE);
}
