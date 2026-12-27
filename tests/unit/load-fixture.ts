import { readFile } from 'node:fs/promises';
import { trajectoryFromMmCIF } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { CIF } from 'molstar/lib/mol-io/reader/cif';
import { type Model, Structure, StructureSymmetry } from 'molstar/lib/mol-model/structure';
import { Task } from 'molstar/lib/mol-task';
import type { Atoms } from '../../src/engine/molstar/structure/atoms';
import { select } from '../../src/engine/molstar/structure/evaluate';
import { linkPolymers } from '../../src/engine/molstar/structure/links';

/** Every model in a file from tests/fixtures, parsed without a plugin or a canvas. */
export async function loadModels(id: string): Promise<Model[]> {
  const data = new Uint8Array(await readFile(new URL(`../fixtures/${id}.bcif`, import.meta.url)));
  const parsed = await CIF.parse(data).run();
  if (parsed.isError) throw new Error(parsed.message);
  const trajectory = await trajectoryFromMmCIF(parsed.result.blocks[0]!).run();
  const models: Model[] = [];
  for (let i = 0; i < trajectory.frameCount; i++) {
    const frame = trajectory.getFrameAtIndex(i);
    models.push(Task.is(frame) ? await frame.run() : frame);
  }
  return models;
}

/** The structure in a file. With `linked` off, its bonds are only those that Mol* finds. */
export async function loadFixture(id: string, { linked = true } = {}): Promise<Structure> {
  const [model] = await loadModels(id);
  if (linked) linkPolymers(model!);
  return Structure.ofModel(model!);
}

export function loadAssembly(model: Model, id: string): Promise<Structure> {
  return StructureSymmetry.buildAssembly(Structure.ofModel(model), id).run();
}

/** What `expression` selects when only `structure` is loaded, as an object called 4hhb. */
export function selectIn(structure: Structure, expression: string): Atoms {
  const object = { name: '4hhb', structure, enabled: true, states: 1, shown: () => [] };
  return select(expression, [object])[0]!;
}
