import { isMergedRenderObject, type GraphicsRenderObject } from 'molstar/lib/mol-gl/render-object';
import { Sphere3D } from 'molstar/lib/mol-math/geometry';
import { BoundaryHelper } from 'molstar/lib/mol-math/geometry/boundary-helper';
import type { Representation } from 'molstar/lib/mol-repr/representation';
import type { Subscription } from 'rxjs';
import { MolstarDrawable } from './drawables';

type AnyRepresentation = Representation.Any;

const helper = new BoundaryHelper('98');

function sphereAround(
  objects: Iterable<GraphicsRenderObject>,
  beyond: readonly Sphere3D[],
  out: Sphere3D,
): Sphere3D {
  const spheres = Array.from(objects)
    .filter(({ values }) => values.drawCount.ref.value > 0)
    .map(({ values }) => values.boundingSphere.ref.value)
    .filter(({ radius }) => radius > 0)
    .concat(beyond);
  helper.reset();
  for (const sphere of spheres) helper.includeSphere(sphere);
  helper.finishedIncludeStep();
  for (const sphere of spheres) helper.radiusSphere(sphere);
  return helper.getSphere(out);
}

/**
 * Mol* joins the objects of many chains into one, in which each chain draws a part of its own. Here,
 * the chains are drawn one by one: they are few, and what is pointed at is found by their own ids.
 */
function* apart(objects: Iterable<GraphicsRenderObject>): Iterable<GraphicsRenderObject> {
  for (const object of objects) {
    if (isMergedRenderObject(object)) yield* object.members;
    else yield object;
  }
}

/** Which of Mol*'s representations are there, and what they draw. */
export class GpuScene {
  private readonly shown = new Map<AnyRepresentation, Map<GraphicsRenderObject, MolstarDrawable>>();
  private readonly updates = new Map<AnyRepresentation, Subscription>();
  private readonly spheres = { all: Sphere3D(), visible: Sphere3D() };
  private measured = false;
  /** What counts for how large the scene is. */
  private settled: readonly GraphicsRenderObject[] = [];
  private changed = false;
  /** Around what isn't made of Mol*'s objects. */
  private beyond: readonly Sphere3D[] = [];
  /** What was made aside, or null while nothing is. It isn't shown. */
  private aside: Map<AnyRepresentation, Map<GraphicsRenderObject, MolstarDrawable>> | null = null;

  get count(): number {
    return this.shown.size;
  }

  get representations(): Iterable<AnyRepresentation> {
    return this.shown.keys();
  }

  /** What `representation` draws, in the order in which it made it. */
  of(representation: AnyRepresentation): readonly MolstarDrawable[] {
    const objects = this.shown.get(representation) ?? this.aside?.get(representation);
    return objects ? [...objects.values()] : [];
  }

  /** Keep what comes until `work` is done from being seen. What is still there then is shown. */
  async keepAside<T>(work: () => Promise<T>): Promise<T> {
    this.aside = new Map();
    try {
      return await work();
    } finally {
      const { aside } = this;
      this.aside = null;
      for (const [representation, objects] of aside) this.shown.set(representation, objects);
      if (aside.size > 0) this.touch();
    }
  }

  /** What there is to draw, whether it can be seen or not. */
  *drawables(): Iterable<MolstarDrawable> {
    for (const objects of this.shown.values()) yield* objects.values();
  }

  get boundingSphere(): Sphere3D {
    this.measure();
    return this.spheres.all;
  }

  get boundingSphereVisible(): Sphere3D {
    this.measure();
    return this.spheres.visible;
  }

  add(representation: AnyRepresentation): void {
    if (!this.updates.has(representation)) {
      const updates = representation.updated.subscribe(() => {
        if (!representation.state.syncManually) this.add(representation);
      });
      this.updates.set(representation, updates);
    }
    const before = this.shown.get(representation);
    const now = new Map<GraphicsRenderObject, MolstarDrawable>();
    for (const object of apart(representation.renderObjects)) {
      const drawable = before?.get(object) ?? MolstarDrawable.from(object);
      if (drawable) now.set(object, drawable);
    }
    if (this.aside && !before) {
      this.aside.set(representation, now);
      return;
    }
    this.shown.set(representation, now);
    this.touch();
  }

  remove(representation: AnyRepresentation): void {
    this.updates.get(representation)?.unsubscribe();
    this.updates.delete(representation);
    if (this.aside?.delete(representation)) return;
    if (this.shown.delete(representation)) this.touch();
  }

  setBeyond(spheres: readonly Sphere3D[]): void {
    this.beyond = spheres;
    this.touch();
  }

  /** Something was changed in place, such as what can be seen. */
  touch(): void {
    this.changed = true;
    this.measured = false;
  }

  clear(): void {
    for (const updates of this.updates.values()) updates.unsubscribe();
    this.updates.clear();
    this.shown.clear();
    this.touch();
  }

  /**
   * Whether anything has come, gone or changed since the last time. Mol*'s scene only grows and
   * shrinks here, so a script that shows something and cuts it at once has the same cut in both.
   */
  settle(): boolean {
    const { changed } = this;
    if (changed) {
      this.changed = false;
      this.measured = false;
      this.settled = Array.from(this.drawables(), ({ object }) => object);
    }
    return changed;
  }

  private measure(): void {
    if (this.measured) return;
    this.measured = true;
    const objects = this.settled;
    sphereAround(objects, this.beyond, this.spheres.all);
    sphereAround(
      objects.filter(({ state }) => state.visible),
      this.beyond,
      this.spheres.visible,
    );
  }
}
