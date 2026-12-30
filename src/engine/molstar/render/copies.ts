import { SortedArray } from 'molstar/lib/mol-data/int';
import { hashFnv32a } from 'molstar/lib/mol-data/util';
import { CustomProperties } from 'molstar/lib/mol-model/custom-property';
import { type ElementIndex, Model, Structure, Unit } from 'molstar/lib/mol-model/structure';
import type { Trajectory } from 'molstar/lib/mol-model/structure/trajectory';
import {
  PluginStateObject as SO,
  PluginStateTransform,
} from 'molstar/lib/mol-plugin-state/objects';
import { type RuntimeContext, Task } from 'molstar/lib/mol-task';
import type { Mat4 } from 'molstar/lib/mol-math/linear-algebra';
import { UUID } from 'molstar/lib/mol-util';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import type { Flags } from '../structure/flags';
import { bind, type Link, linkLike } from '../structure/links';
import { predictLike } from '../structure/residues';

/**
 * The same atoms as a molecule of its own, which can have other colours. What is in the file is
 * shared, so copies take little time and memory.
 */
export function copyModel(model: Model): Model {
  const copy: Model = {
    ...model,
    id: UUID.create22(),
    customProperties: new CustomProperties(),
    _staticPropertyData: { ...model._staticPropertyData },
    _dynamicPropertyData: { ...model._dynamicPropertyData },
  };
  linkLike(model, copy);
  predictLike(model, copy);
  return copy;
}

/** Copies of all states of `original`, or of one, counting from 1. Made when they are needed. */
export function copyTrajectory(original: Trajectory, state?: number): Trajectory {
  const copies = new Map<number, Model>();
  const copy = (index: number, model: Model) => {
    const known = copies.get(index) ?? copyModel(model);
    copies.set(index, known);
    return known;
  };
  const count = state === undefined ? original.frameCount : 1;
  return {
    duration: count,
    frameCount: count,
    representative: copyModel(original.representative),
    getFrameAtIndex(i) {
      const index = state === undefined ? i : state - 1;
      const frame = original.getFrameAtIndex(index);
      if (!Task.is(frame)) return copy(index, frame);
      return Task.create('Copy model', async (ctx) => copy(index, await frame.runInContext(ctx)));
    },
  };
}

/** The states of `original`, each changed by `change` when it is needed. `first` is state `at`. */
export function changedTrajectory(
  original: Trajectory,
  at: number,
  first: Model,
  change: (ctx: RuntimeContext, model: Model) => Promise<Model>,
): Trajectory {
  const changed = new Map([[at - 1, first]]);
  return {
    duration: original.duration,
    frameCount: original.frameCount,
    representative: first,
    getFrameAtIndex(index) {
      const known = changed.get(index);
      if (known) return known;
      return Task.create('Change model', async (ctx) => {
        const frame = original.getFrameAtIndex(index);
        const model = Task.is(frame) ? await frame.runInContext(ctx) : frame;
        const made = await change(ctx, model);
        changed.set(index, made);
        return made;
      });
    },
  };
}

/** The states of a path as models that differ in nothing but where their atoms are. */
export function trajectoryAlong(
  model: Model,
  links: readonly Link[],
  places: readonly Float32Array[],
): Trajectory {
  const total = model.atomicHierarchy.atoms._rowCount;
  const frames = places.map((place, index) => {
    const axis = (k: number) => Float32Array.from({ length: total }, (_, i) => place[3 * i + k]!);
    const frame: Model = {
      ...copyModel(model),
      modelNum: index + 1,
      atomicConformation: {
        ...model.atomicConformation,
        ...{ id: UUID.create22(), x: axis(0), y: axis(1), z: axis(2) },
      },
    };
    Model.TrajectoryInfo.set(frame, { index, size: places.length });
    return frame;
  });
  bind(frames, links);
  return {
    duration: frames.length,
    frameCount: frames.length,
    representative: frames[0]!,
    getFrameAtIndex: (index) => frames[index]!,
  };
}

/** Puts a trajectory that was made elsewhere into Mol*'s state. */
export const GivenTrajectory = PluginStateTransform.BuiltIn({
  name: 'heme-given-trajectory',
  display: { name: 'Trajectory' },
  from: SO.Root,
  to: SO.Molecule.Trajectory,
  params: { trajectory: PD.Value<Trajectory>(undefined as never, { isHidden: true }) },
})({
  apply: ({ params }) => new SO.Molecule.Trajectory(params.trajectory, { label: 'Copy' }),
});

/** Leaves out the atoms that aren't flagged, as if they had never been there. */
export const Remaining = PluginStateTransform.BuiltIn({
  name: 'heme-remaining',
  display: { name: 'Remaining atoms' },
  from: SO.Molecule.Structure,
  to: SO.Molecule.Structure,
  params: { flags: PD.Value<Flags>(new Map(), { isHidden: true }) },
})({
  apply: ({ a, params }) =>
    new SO.Molecule.Structure(remaining(a.data, params.flags), { label: a.label }),
});

/** Turns and shifts a structure, as if its file had it there. */
export const Moved = PluginStateTransform.BuiltIn({
  name: 'heme-moved',
  display: { name: 'Moved' },
  from: SO.Molecule.Structure,
  to: SO.Molecule.Structure,
  params: { matrix: PD.Value<Mat4>(undefined as never, { isHidden: true }) },
})({
  apply: ({ a, params }) => {
    // Without a parent, which would stay where it is.
    const { units } = Structure.transform(a.data, params.matrix);
    return new SO.Molecule.Structure(Structure.create([...units]), { label: a.label });
  },
});

export function remaining(structure: Structure, flags: Flags): Structure {
  // Mol* takes units with the same invariant id to have the same atoms, and draws them once.
  const alike = new Map<string, number>();
  const units: Unit[] = [];
  for (const unit of structure.units) {
    const kept = flags.get(unit.conformation.operator.name);
    const elements: ElementIndex[] = [];
    for (const element of unit.elements as ArrayLike<ElementIndex> as ElementIndex[]) {
      if (kept?.[element]) elements.push(element);
    }
    if (elements.length === 0) continue;
    const sorted = SortedArray.ofSortedArray<ElementIndex>(Int32Array.from(elements) as never);
    const key = `${unit.invariantId}/${elements.length}/${hashFnv32a(sorted as never)}`;
    if (!alike.has(key)) alike.set(key, unit.id);
    const child = unit.getChild(sorted as never);
    units.push(child.getCopy(unit.id, alike.get(key)!, unit.chainGroupId));
  }
  // Without a parent, so that surfaces close over what was next to them.
  return Structure.create(units);
}
