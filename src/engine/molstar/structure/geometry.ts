import { OrderedSet } from 'molstar/lib/mol-data/int';
import { BoundaryHelper } from 'molstar/lib/mol-math/geometry/boundary-helper';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { PrincipalAxes } from 'molstar/lib/mol-math/linear-algebra/matrix/principal-axes';
import { ModelSymmetry } from 'molstar/lib/mol-model-formats/structure/property/symmetry';
import {
  type Structure,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type { Granularity } from '../../types';
import { Atoms, copyOf } from './atoms';
import { atomsFlaggedIn } from './carry-over';
import { isHydrogen } from './peculiarities';

/** A sphere around all of `parts`. */
export function boundingSphere(parts: readonly Atoms[]): { center: Vec3; radius: number } {
  const helper = new BoundaryHelper('98');
  const spheres = parts.map((atoms) => Atoms.getBoundary(atoms).sphere);
  if (spheres.length === 1) return spheres[0]!;
  for (const sphere of spheres) helper.includeSphere(sphere);
  helper.finishedIncludeStep();
  for (const sphere of spheres) helper.radiusSphere(sphere);
  return helper.getSphere();
}

/** x, y, z of every atom, one after the other. */
export function positionsOf(parts: readonly Atoms[], hydrogens = true): number[] {
  const positions: number[] = [];
  const position = Vec3();
  for (const { elements } of parts) {
    for (const { unit, indices } of elements) {
      OrderedSet.forEach(indices, (i) => {
        if (!hydrogens && Unit.isAtomic(unit)) {
          const { type_symbol } = unit.model.atomicHierarchy.atoms;
          if (isHydrogen(String(type_symbol.value(unit.elements[i]!)))) return;
        }
        unit.conformation.position(unit.elements[i]!, position);
        positions.push(position[0]!, position[1]!, position[2]!);
      });
    }
  }
  return positions;
}

/**
 * From where to look so that the atoms spread out most from left to right and least towards the
 * viewer. Of the four ways to do that, the one that turns the scene least.
 */
export function principalView(
  positions: number[],
  now: { position: Vec3; target: Vec3; up: Vec3 },
): { back: Vec3; up: Vec3 } | undefined {
  if (positions.length < 9) return undefined;
  const { dirA, dirB, dirC } = PrincipalAxes.calculateMomentsAxes(positions);
  if ([dirA, dirB, dirC].some((direction) => !(Vec3.magnitude(direction) > 1e-6))) return undefined;
  const back = Vec3.normalize(Vec3(), dirC);
  const up = Vec3.normalize(Vec3(), dirB);
  if (Vec3.dot(back, Vec3.sub(Vec3(), now.position, now.target)) < 0) Vec3.negate(back, back);
  if (Vec3.dot(up, now.up) < 0) Vec3.negate(up, up);
  return { back, up };
}

/** Everything of the same residue, chain or object as `atoms`, in the same copy. */
export function extendTo(granularity: Exclude<Granularity, 'molecule'>, atoms: Atoms): Atoms {
  switch (granularity) {
    case 'atom':
      return atoms;
    case 'residue':
      return Atoms.extendToWholeResidues(atoms);
    case 'chain':
      return wholeChain(atoms);
    case 'object':
      return Atoms.all(atoms.structure);
  }
}

/**
 * Mol* splits what authors call a chain into the polymer, each ligand and the waters, and puts the
 * waters of all chains together, so this goes by atom.
 */
function wholeChain(atoms: Atoms): Atoms {
  const first = Atoms.getFirstLocation(atoms);
  if (!first) return atoms;
  const { structure } = atoms;
  const { chains, chainAtomSegments } = first.unit.model.atomicHierarchy;
  const wanted = Props.chain.auth_asym_id(first);
  const flags = Uint8Array.from(chainAtomSegments.index, (chain) =>
    chains.auth_asym_id.value(chain) === wanted ? 1 : 0,
  );
  const copy = copyOf(structure, first.unit);
  return atomsFlaggedIn(structure, (unit) =>
    copyOf(structure, unit) === copy ? flags : undefined,
  );
}

/** Files that aren't of crystals leave the cell out, or give a cube of 1 Å. */
export function hasUnitCell(structure: Structure): boolean {
  const model = structure.models[0];
  const symmetry = model && ModelSymmetry.Provider.get(model);
  return !!symmetry && symmetry.spacegroup.cell.volume > 1.001;
}
