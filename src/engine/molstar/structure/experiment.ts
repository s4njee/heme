import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import type { Model } from 'molstar/lib/mol-model/structure';
import type { Experiment } from '../../types';
import { isPredicted } from './residues';

/** Longer names, by how they start, with what people call them. */
const METHODS: readonly (readonly [RegExp, string])[] = [
  [/x-?ray/i, 'X-ray'],
  [/electron microscopy/i, 'Cryo-EM'],
  [/nmr/i, 'NMR'],
  [/neutron/i, 'Neutron'],
  [/electron cryst/i, 'Electron diffraction'],
  [/fib(er|re)/i, 'Fibre diffraction'],
  [/theoretical|integrative|predicted/i, 'Model'],
];

function describe(method: string, resolution: number | null): Experiment | null {
  if (!method) return null;
  const short = METHODS.find(([pattern]) => pattern.test(method))?.[1];
  return { method: short ?? method, resolution: resolution && resolution > 0 ? resolution : null };
}

export function experimentOf(model: Model): Experiment | null {
  if (isPredicted(model)) return { method: 'Predicted', resolution: null };
  if (!MmcifFormat.is(model.sourceData)) return null;
  const { categories } = model.sourceData.data.frame;
  const number = (category: string, field: string) => {
    const found = categories[category]?.getField(field);
    return found && found.rowCount > 0 && found.valueKind(0) === 0 ? found.float(0) : null;
  };
  const resolution =
    number('refine', 'ls_d_res_high') ??
    number('em_3d_reconstruction', 'resolution') ??
    number('reflns', 'd_resolution_high');
  return describe(categories.exptl?.getField('method')?.str(0) ?? '', resolution);
}

/** The records of a PDB file that say so, which Mol* leaves out. */
export function experimentOfPdb(text: string): Experiment | null {
  const start = text.slice(0, 200_000);
  const method = /^EXPDTA {4}(.*)$/m.exec(start)?.[1]?.trim() ?? '';
  const resolution = /^REMARK {3}2 RESOLUTION\. +([\d.]+)/m.exec(start)?.[1];
  return describe(method, resolution ? Number(resolution) : null);
}
