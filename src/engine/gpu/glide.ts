import type { Column, Kind } from './drawable';
import { WORDS } from './drawable';

/** Which numbers of an element are places. The others stay what they are. */
const PLACES: Readonly<Record<Kind, number>> = {
  spheres: 3,
  cylinders: 6,
  mesh: 3,
  lines: 6,
  points: 3,
  text: 3,
};

/** A normal is folded into the last number of a corner of a mesh. */
const NORMAL = 4;

const short = (value: number) => (value << 16) >> 16;

/** Between two folded normals, or the nearer one where they lie across a fold. */
export function blendNormals(a: number, b: number, share: number): number {
  if (a === b) return a;
  const [u, v] = [short(a), short(a >>> 16)];
  const [du, dv] = [short(b) - u, short(b >>> 16) - v];
  if (Math.abs(du) + Math.abs(dv) > 32767) return share < 0.5 ? a : b;
  const [x, y] = [Math.round(u + du * share), Math.round(v + dv * share)];
  return ((x & 0xffff) | ((y & 0xffff) << 16)) >>> 0;
}

/** Write what is between the shapes `a` and `b`, which have the same elements, into `out`. */
export function blend(
  kind: Kind,
  a: Float32Array,
  b: Float32Array,
  share: number,
  out: Float32Array,
): void {
  const words = WORDS[kind];
  const places = PLACES[kind];
  // As whole numbers, since a folded normal can look like something that isn't a number.
  const bits = (of: Float32Array) => new Uint32Array(of.buffer, of.byteOffset, of.length);
  const [from, to, whole] = [bits(a), bits(b), bits(out)];
  whole.set(from);
  for (let at = 0; at < out.length; at += words) {
    for (let k = at; k < at + places; k++) out[k] = a[k]! + (b[k]! - a[k]!) * share;
    if (kind === 'mesh')
      whole[at + NORMAL] = blendNormals(from[at + NORMAL]!, to[at + NORMAL]!, share);
  }
}

/** The shapes of something in each of its states. They can be made when they are needed. */
export interface Frames {
  readonly count: number;
  at(index: number): Float32Array;
}

/** A shape that can be anywhere between its states. It is as it was given until it glides. */
export class Gliding implements Column<Float32Array> {
  private frames: Frames | null = null;
  private place = 0;
  /** What the frames were made for. */
  private made = -1;
  private changes = 0;
  private seen = -1;
  private out = new Float32Array(0);

  constructor(
    private readonly kind: Kind,
    readonly still: Column<Float32Array>,
  ) {}

  /** Whether the frames are there, and still for the shape that it has. */
  get glides(): boolean {
    return this.frames !== null && this.made === this.still.version;
  }

  /** Null to be still again. */
  along(frames: Frames | null, place = 0): void {
    this.frames = frames;
    this.place = place;
    this.made = this.still.version;
    this.changes++;
  }

  /** Counts from 0 for the first state, with fractions for what is between two. */
  to(place: number): void {
    if (!this.frames || place === this.place) return;
    this.place = place;
    this.changes++;
  }

  get version(): number {
    const { version } = this.still;
    if (version !== this.seen) {
      this.seen = version;
      this.changes++;
    }
    return this.changes;
  }

  read(): Float32Array {
    const { frames, place, kind } = this;
    if (!frames || !this.glides) return this.still.read();
    const first = Math.max(0, Math.min(frames.count - 1, Math.floor(place)));
    const share = place - first;
    const a = frames.at(first);
    if (share <= 0 || first === frames.count - 1) return a;
    if (this.out.length !== a.length) this.out = new Float32Array(a.length);
    blend(kind, a, frames.at(first + 1), share, this.out);
    return this.out;
  }
}

/** How see-through each element is, where some of them come or go between states. */
export class Fading implements Column<Uint8Array> {
  private frames: readonly (Uint8Array | null)[] | null = null;
  /** The elements that come or go. The others are as they were given. */
  private changing: readonly number[] = [];
  private place = 0;
  private changes = 0;
  private seen = '';

  constructor(
    /** Null while nothing can be seen through. */
    private readonly given: () => Column<Uint8Array> | null,
    private readonly size: () => number,
  ) {}

  get still(): Uint8Array | null {
    return this.given()?.read() ?? null;
  }

  along(frames: readonly (Uint8Array | null)[], place: number): void {
    const [first, last] = [frames[0] ?? null, frames.at(-1) ?? null];
    const changing: number[] = [];
    for (let i = 0; i < (first ?? last ?? []).length; i++) {
      if ((first?.[i] ?? 0) !== (last?.[i] ?? 0)) changing.push(i);
    }
    this.changing = changing;
    this.frames = changing.length > 0 ? frames : null;
    this.place = place;
    this.changes++;
  }

  to(place: number): void {
    if (!this.frames || place === this.place) return;
    this.place = place;
    this.changes++;
  }

  private at(element: number): number {
    const frames = this.frames!;
    const first = Math.max(0, Math.min(frames.length - 1, Math.floor(this.place)));
    const a = frames[first]?.[element] ?? 0;
    const b = frames[Math.min(first + 1, frames.length - 1)]?.[element] ?? 0;
    return Math.round(a + (b - a) * (this.place - first));
  }

  /** Null if nothing can be seen through now. */
  get column(): Column<Uint8Array> | null {
    const given = this.given();
    if (!this.frames) return given;
    if (!given || this.changing.length === given.read().filter((clear) => clear > 0).length) {
      return this.changing.some((element) => this.at(element) > 0) ? this : null;
    }
    return this;
  }

  get version(): number {
    const given = this.given();
    const now = given ? String(given.version) : '';
    if (now !== this.seen) {
      this.seen = now;
      this.changes++;
    }
    return this.changes;
  }

  read(): Uint8Array {
    const out = this.still?.slice() ?? new Uint8Array(this.size());
    for (const element of this.changing) out[element] = this.at(element);
    return out;
  }
}
