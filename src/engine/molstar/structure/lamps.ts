import { OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { type StructureElement, Unit } from 'molstar/lib/mol-model/structure';
import { Atoms } from './atoms';
import { isHydrogen } from './peculiarities';

/** One residue, which shines from its middle. */
export interface Lamp {
  readonly place: readonly [x: number, y: number, z: number];
  /** Without hydrogens. */
  readonly size: number;
  readonly unit: Unit;
  readonly indices: readonly StructureElement.UnitIndex[];
}

/** A lamp for each residue among these atoms. */
export function lampsIn({ elements }: Atoms): Lamp[] {
  const lamps: Lamp[] = [];
  const position = Vec3();
  for (const { unit, indices } of elements) {
    if (!Unit.isAtomic(unit)) continue;
    const { type_symbol } = unit.model.atomicHierarchy.atoms;
    const residues = new Map<number, StructureElement.UnitIndex[]>();
    OrderedSet.forEach(indices, (i) => {
      const residue = unit.residueIndex[unit.elements[i]!]!;
      const held = residues.get(residue);
      if (held) held.push(i);
      else residues.set(residue, [i]);
    });
    for (const atoms of residues.values()) {
      const middle = Vec3();
      let size = 0;
      for (const i of atoms) {
        const element = unit.elements[i]!;
        if (isHydrogen(String(type_symbol.value(element)))) continue;
        Vec3.add(middle, middle, unit.conformation.position(element, position));
        size++;
      }
      if (size === 0) continue;
      const place = [middle[0]! / size, middle[1]! / size, middle[2]! / size] as const;
      lamps.push({ place, size, unit, indices: atoms });
    }
  }
  return lamps;
}

/** The atoms that shine. */
export function atomsOfLamps(like: Atoms, lamps: readonly Lamp[]): Atoms {
  const units = new Map<Unit, StructureElement.UnitIndex[]>();
  for (const { unit, indices } of lamps) {
    units.set(unit, [...(units.get(unit) ?? []), ...indices]);
  }
  return Atoms(
    like.structure,
    [...units].map(([unit, indices]) => ({
      unit,
      indices: OrderedSet.ofSortedArray(SortedArray.ofUnsortedArray(indices)),
    })),
  );
}
