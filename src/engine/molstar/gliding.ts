import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Frames } from '../gpu/glide';
import { eased } from './render/flight';
import type { ObjectView } from './render/object-view';
import type { Part, Stage } from './render/stage';
import { Following, type Leaders } from './render/webgpu/following';
import type { Path } from './structure/morph';

/** An object that has a way from its first state to its last. */
export interface Mover {
  readonly id: number;
  readonly name: string;
  readonly states: number;
  readonly state: number;
  readonly view: ObjectView;
  readonly path: Path;
  /** Where the object was put, if that isn't where its file has it. */
  readonly matrix: Mat4 | null;
}

interface Host {
  readonly stage: Stage;
  mover(id: number): Mover | null;
  /** The same object in another state, with nothing on it that has no shapes in between. */
  drawState(id: number, state: number): Promise<ObjectView>;
  /** How long one way takes, in seconds. */
  seconds(): number;
  /** Something has moved. Places count from 0 for the first state. */
  moved(mover: Mover, place: number): void;
}

/** What can't be made in each state and compared, because each has other corners. */
export const FOLLOWS: ReadonlySet<string> = new Set(['surface', 'mesh', 'dots']);

/** How long to stay at either end, in seconds. */
const REST = 0.8;

interface Glide {
  /** From 0 for the first state to one less than there are. */
  place: number;
  /** How far into going there and back, in seconds, or null while it is held. */
  clock: number | null;
  /** The shapes in each state, by layer and part. */
  shapes: Map<string, readonly Float32Array[]>;
  /** How see-through they are in each state. */
  fades: Map<string, readonly (Uint8Array | null)[]>;
  /** What has nothing in between, and goes along with the atoms instead. */
  followers: Set<string>;
  getting: Promise<void> | null;
}

/** Moves objects smoothly between their states, where our own renderer draws. */
export class Glides {
  private readonly all = new Map<number, Glide>();
  private frame = 0;
  private last = 0;
  private frozen = false;

  constructor(private readonly host: Host) {}

  private glideOf(mover: Mover): Glide {
    let glide = this.all.get(mover.id);
    if (!glide) {
      glide = {
        place: mover.state - 1,
        clock: null,
        shapes: new Map(),
        fades: new Map(),
        followers: new Set(),
        getting: null,
      };
      this.all.set(mover.id, glide);
    }
    return glide;
  }

  /** Where an object is between its states, if it was ever anywhere else than at one. */
  placeOf(id: number): number | null {
    const glide = this.all.get(id);
    return glide?.place ?? null;
  }

  /** Get the shapes in between. Without that, the first moments of a movement would be missed. */
  async prepare(mover: Mover): Promise<void> {
    const glide = this.glideOf(mover);
    if (!this.attach(mover, glide)) await this.get(mover, glide);
  }

  /** Go there and back, over and over, from where it is. */
  play(mover: Mover): void {
    const glide = this.glideOf(mover);
    glide.clock ??= this.host.seconds() * whenAt(glide.place / (mover.states - 1));
    this.wake();
  }

  /** Come to rest at the nearest state, and tell which that is. */
  async rest(mover: Mover): Promise<number> {
    const glide = this.all.get(mover.id);
    if (!glide || glide.clock === null) return mover.state;
    glide.clock = null;
    const [from, to] = [glide.place, Math.round(glide.place)];
    const started = performance.now();
    for (let share = 0; share < 1;) {
      await new Promise(requestAnimationFrame);
      share = Math.min(1, (performance.now() - started) / 150);
      this.show(mover.id, glide, from + (to - from) * eased(share));
    }
    return to + 1;
  }

  /** Stay at a place between the states. Its own state is where it is drawn. */
  hold(mover: Mover, place = mover.state - 1): void {
    const glide = place === mover.state - 1 ? this.all.get(mover.id) : this.glideOf(mover);
    if (!glide) return;
    glide.clock = null;
    if (glide.place !== place) this.show(mover.id, glide, place);
  }

  /** Stand still, for pictures that take a while or that come one by one. */
  freeze(frozen: boolean): void {
    this.frozen = frozen;
    if (!frozen) this.wake();
  }

  /** Go on by some seconds. With `round`, going there and back takes that long. */
  step(seconds: number, round?: number): void {
    const usual = 2 * (this.host.seconds() + REST);
    this.advance(round === undefined ? seconds : (seconds * usual) / round);
  }

  /** Start again from the first state. */
  rewind(): void {
    for (const glide of this.all.values()) if (glide.clock !== null) glide.clock = 0;
    this.advance(0);
  }

  /** An object is drawn anew, in one of its states. */
  arrived({ id, state }: Pick<Mover, 'id' | 'state'>): void {
    const glide = this.all.get(id);
    if (glide && glide.clock === null) glide.place = state - 1;
  }

  forget(id: number): void {
    this.all.delete(id);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.frozen = true;
    this.all.clear();
  }

  private wake(): void {
    if (this.frame || this.frozen) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    // After a while in another tab, go on from here.
    const passed = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const playing = !this.frozen && this.advance(passed);
    this.frame = playing ? requestAnimationFrame(this.tick) : 0;
  };

  private advance(passed: number): boolean {
    let playing = false;
    for (const [id, glide] of this.all) {
      if (glide.clock === null) continue;
      const mover = this.host.mover(id);
      if (!mover) {
        this.all.delete(id);
        continue;
      }
      playing = true;
      const seconds = this.host.seconds();
      glide.clock = (glide.clock + passed) % (2 * (seconds + REST));
      this.show(id, glide, placeAt(glide.clock, seconds) * (mover.states - 1));
    }
    return playing;
  }

  private show(id: number, glide: Glide, place: number): void {
    const mover = this.host.mover(id);
    if (!mover) return;
    // Something can be drawn in another way since.
    this.attach(mover, glide);
    glide.place = place;
    for (const { part } of this.partsOf(mover.view)) {
      part.shape.to(place);
      part.fade.to(place);
    }
    this.host.moved(mover, place);
  }

  private partsOf(view: ObjectView): { key: string; layer: string; part: Part }[] {
    return view
      .drawings()
      .flatMap(([layer, representation]) =>
        this.host.stage
          .partsOf(representation)
          .map((part, i) => ({ key: `${layer}/${i}`, layer, part })),
      );
  }

  /** Give shapes that are known to what is drawn now. False if some of them aren't. */
  private attach(mover: Mover, glide: Glide): boolean {
    let complete = true;
    for (const { key, part } of this.partsOf(mover.view)) {
      if (part.shape.glides) continue;
      const still = part.shape.still.read();
      if (glide.followers.has(key)) {
        part.shape.along(this.following(mover, part, still), glide.place);
        part.fade.along(glide.fades.get(key) ?? [], glide.place);
        continue;
      }
      const shapes = glide.shapes.get(key);
      const here = shapes?.[mover.state - 1];
      if (!shapes || !here || !areEqual(here, still)) complete = false;
      else {
        part.shape.along({ count: shapes.length, at: (index) => shapes[index]! }, glide.place);
        part.fade.along(glide.fades.get(key) ?? [], glide.place);
      }
    }
    return complete;
  }

  private get(mover: Mover, glide: Glide): Promise<void> {
    glide.getting ??= this.getNow(mover, glide)
      .catch((cause: unknown) => {
        // Without shapes in between, it can still be seen in each state.
        console.error(cause);
        glide.clock = null;
      })
      .finally(() => (glide.getting = null));
    return glide.getting;
  }

  private async getNow({ id, states }: Mover, glide: Glide): Promise<void> {
    const { host } = this;
    const all: Map<string, { shape: Float32Array; clear: Uint8Array | null }>[] = [];
    await host.stage.aside(async () => {
      for (let state = 1; state <= states; state++) {
        const now = host.mover(id);
        if (!now) return;
        const own = state === now.state;
        const view = own ? now.view : await host.drawState(id, state);
        const parts = this.partsOf(view);
        all.push(
          new Map(
            parts.map(({ key, part: { shape, fade } }) => {
              return [
                key,
                { shape: shape.still.read().slice(), clear: fade.still?.slice() ?? null },
              ];
            }),
          ),
        );
        if (!own) await view.remove();
      }
    });
    const mover = host.mover(id);
    if (!mover || all.length < states) return;
    glide.shapes.clear();
    glide.fades.clear();
    glide.followers.clear();
    for (const { key, layer, part } of this.partsOf(mover.view)) {
      const shapes = all.map((shapesIn) => shapesIn.get(key)?.shape);
      const still = part.shape.still.read();
      const alike = shapes.every((shape) => shape?.length === still.length);
      if (!FOLLOWS.has(layer) && alike && areEqual(shapes[mover.state - 1]!, still)) {
        glide.shapes.set(key, shapes as Float32Array[]);
      } else {
        glide.followers.add(key);
      }
      const fades = all.map((one) => one.get(key)?.clear ?? null);
      const size = part.fade.still?.length ?? fades.find((one) => one)?.length;
      if (fades.every((one) => !one || one.length === size)) glide.fades.set(key, fades);
    }
    this.attach(mover, glide);
  }

  private following({ path, matrix, state }: Mover, part: Part, still: Float32Array): Frames {
    const place = part.places.read();
    // Either the shape is where the atoms are on screen, or it is put there as they are.
    const put = matrix && Mat4.isIdentity(Mat4.fromArray(Mat4(), place, 0)) ? matrix : null;
    const places = put ? path.places.map((one) => movedBy(one, put)) : path.places;
    const leaders: Leaders = { places, parts: path.parts };
    return new Following(part.kind, still.slice(), leaders, state - 1);
  }
}

function movedBy(places: Float32Array, matrix: Mat4): Float32Array {
  const out = new Float32Array(places.length);
  const at = Vec3();
  for (let i = 0; i < places.length; i += 3) {
    Vec3.transformMat4(at, Vec3.fromArray(at, places, i), matrix);
    Vec3.toArray(at, out, i);
  }
  return out;
}

function areEqual(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  const [x, y] = [a, b].map((one) => new Uint32Array(one.buffer, one.byteOffset, one.length));
  for (let i = 0; i < a.length; i++) if (x![i] !== y![i]) return false;
  return true;
}

/** From 0 to 1 and back, with a rest at both ends. */
export function placeAt(clock: number, seconds: number): number {
  if (clock < seconds) return eased(clock / seconds);
  if (clock < seconds + REST) return 1;
  if (clock < 2 * seconds + REST) return eased(1 - (clock - seconds - REST) / seconds);
  return 0;
}

/** When something that starts slowly is at `share` of its way, as a share of the time. */
function whenAt(share: number): number {
  let [low, high] = [0, 1];
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (eased(middle) < share) low = middle;
    else high = middle;
  }
  return share >= 1 ? 1 : low;
}
