import {
  calcValenceModel,
  type ValenceModel,
} from 'molstar/lib/mol-model-props/computed/chemistry/valence-model';
import { type Model, Structure } from 'molstar/lib/mol-model/structure';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import { Atoms } from './atoms';
import { atomsFlagged } from './carry-over';

/**
 * The charge, hydrogens and shape of every atom, from its bonds. Next to several alternate
 * locations an atom would seem to have too many of those, so the structure has only the first.
 */
export async function valencesOf(
  ctx: RuntimeContext,
  model: Model,
): Promise<{ structure: Structure; valences: ReadonlyMap<number, ValenceModel> }> {
  const whole = Structure.ofModel(model);
  const first = Atoms.toStructure(atomsFlagged(whole, firstAlternates(model)));
  const structure = Structure.create(first.units);
  const valences = await calcValenceModel(ctx, structure, {
    assignCharge: 'always',
    assignH: 'always',
  });
  return { structure, valences };
}

/** One flag per atom: 0 where another alternate location of its residue comes first. */
export function firstAlternates(model: Model): Uint8Array {
  const { atoms, residueAtomSegments } = model.atomicHierarchy;
  const { offsets } = residueAtomSegments;
  const flags = new Uint8Array(atoms._rowCount);
  for (let residue = 0; residue < offsets.length - 1; residue++) {
    let first = '';
    for (let atom = offsets[residue]!; atom < offsets[residue + 1]!; atom++) {
      const alternate = atoms.label_alt_id.value(atom);
      first ||= alternate;
      if (!alternate || alternate === first) flags[atom] = 1;
    }
  }
  return flags;
}
