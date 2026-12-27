import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { ModelSymmetry } from 'molstar/lib/mol-model-formats/structure/property/symmetry';
import type { Model } from 'molstar/lib/mol-model/structure';
import type { AssemblySummary } from '../../types';

/**
 * The biological assemblies that a file defines, without those that only repeat what the file
 * lists: for most entries the two are the same, and there is nothing to choose.
 */
export function assembliesOf(model: Model): AssemblySummary[] {
  const { chains } = model.atomicHierarchy;
  const all = new Set<string>();
  for (let i = 0; i < chains._rowCount; i++) all.add(chains.label_asym_id.value(i));

  const result: AssemblySummary[] = [];
  for (const { id, operatorGroups } of ModelSymmetry.Provider.get(model)?.assemblies ?? []) {
    const copies = new Map<string, number>();
    let moved = false;
    for (const { asymIds, operators } of operatorGroups) {
      moved ||= operators.some((operator) => !operator.isIdentity);
      for (const chain of asymIds ?? all) {
        copies.set(chain, (copies.get(chain) ?? 0) + operators.length);
      }
    }
    const unchanged = !moved && [...all].every((chain) => copies.get(chain) === 1);
    if (!unchanged) result.push({ id, form: formOf(model, id) });
  }
  return result;
}

/** How many chains work together, in the file's own word: “tetrameric”. */
function formOf(model: Model, id: string): string {
  if (!MmcifFormat.is(model.sourceData)) return '';
  const table = model.sourceData.data.db.pdbx_struct_assembly;
  for (let i = 0; i < table._rowCount; i++) {
    if (table.id.value(i) === id) return table.oligomeric_details.value(i).toLowerCase();
  }
  return '';
}
