import { VdwRadius } from 'molstar/lib/mol-model/structure/model/properties/atomic';
import { StructureProperties as Props } from 'molstar/lib/mol-model/structure';
import { Atoms } from './atoms';

/** What is around hollows: proteins and nucleic acids, and not what sits inside, such as a heme. */
export function wallsOf(polymers: readonly Atoms[]): {
  readonly positions: Float32Array;
  readonly radii: Float32Array;
} {
  const positions: number[] = [];
  const radii: number[] = [];
  for (const atoms of polymers) {
    Atoms.forEachLocation(atoms, (location) => {
      // Of atoms that were seen in two places, the likelier one is the wall.
      if (Props.atom.label_alt_id(location) && Props.atom.occupancy(location) < 0.5) return;
      positions.push(Props.atom.x(location), Props.atom.y(location), Props.atom.z(location));
      radii.push(VdwRadius(Props.atom.type_symbol(location)));
    });
  }
  return { positions: Float32Array.from(positions), radii: Float32Array.from(radii) };
}
