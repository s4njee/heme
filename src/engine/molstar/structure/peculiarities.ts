import type { ElementIndex, Model, ResidueIndex } from 'molstar/lib/mol-model/structure';

/** Calls `visit` with the first atom of each residue, and the one after its last. */
export function forEachResidue(model: Model, visit: (first: number, end: number) => void): void {
  const { offsets, count } = model.atomicHierarchy.residueAtomSegments;
  for (let i = 0 as ResidueIndex; i < count; i++) visit(offsets[i]!, offsets[i + 1]!);
}

export function isHydrogen(element: string): boolean {
  return element === 'H' || element === 'D';
}

export interface Peculiarities {
  readonly hydrogens: boolean;
  /** Every id that marks an alternate location, in alphabetical order. */
  readonly alternates: readonly string[];
  /** How many residues have more than one. */
  readonly alternateResidues: number;
}

/** Of all atoms, or only of those that `present` flags. */
export function peculiaritiesOf(model: Model, present?: Uint8Array): Peculiarities {
  const { label_alt_id: alternates, type_symbol: elements } = model.atomicHierarchy.atoms;
  const ids = new Set<string>();
  let hydrogens = false;
  let alternateResidues = 0;
  forEachResidue(model, (first, end) => {
    let has = false;
    for (let atom = first; atom < end; atom++) {
      if (present?.[atom] === 0) continue;
      hydrogens ||= isHydrogen(String(elements.value(atom)));
      const id = alternates.value(atom);
      if (id) ids.add(id);
      has ||= id !== '';
    }
    if (has) alternateResidues++;
  });
  return { hydrogens, alternates: [...ids].sort(), alternateResidues };
}

/** Where else the residue of an atom was seen. */
export function alternatesAt(model: Model, atom: ElementIndex): string[] {
  const { atoms, residueAtomSegments } = model.atomicHierarchy;
  const residue = residueAtomSegments.index[atom]!;
  const ids = new Set<string>();
  for (
    let i = residueAtomSegments.offsets[residue]!;
    i < residueAtomSegments.offsets[residue + 1]!;
    i++
  ) {
    const id = atoms.label_alt_id.value(i);
    if (id) ids.add(id);
  }
  return [...ids].sort();
}
