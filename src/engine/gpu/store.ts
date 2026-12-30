import type { Atlas, Column, Drawable, Per } from './drawable';

const PER: Record<Per, number> = {
  all: 0,
  instance: 1,
  group: 2,
  groupInstance: 3,
  vertex: 4,
  vertexInstance: 5,
};

/** As in shaders/common.ts. */
const FLAGS = {
  unlit: 1,
  cel: 2,
  twoColors: 4,
  shrinks: 8,
  round: 16,
  flat: 32,
  flipped: 64,
  clear: 128,
  solid: 512,
  twoSided: 1024,
  glows: 2048,
} as const;

/** Next to the mark, in a number of its own, so that marks don't count as a new look. */
const EACH = 256;

const NUMBERS = 32;

/** The buffers that a shader reads, in the order of its bindings after the numbers. */
const SLOTS = [
  'shape',
  'places',
  'colors',
  'sizes',
  'marks',
  'clearness',
  'corners',
  'glow',
] as const;
type Slot = (typeof SLOTS)[number];

interface Held {
  buffer: GPUBuffer;
  version: number;
}

export interface Change {
  /** Something looks different. */
  scene: boolean;
  /** Only what is pointed at or selected has changed. */
  marks: boolean;
}

export interface Meaning {
  readonly of: Drawable;
  readonly instance: number;
  readonly group: number;
}

/** One drawable on the graphics card. */
export class Stored {
  private readonly numbers = new Float32Array(NUMBERS);
  private readonly whole = new Uint32Array(this.numbers.buffer);
  private readonly before = new Uint32Array(NUMBERS);
  private readonly uniform: GPUBuffer;
  private readonly held = new Map<Slot, Held>();
  private index: Held | null = null;
  private bound: GPUBindGroup | null = null;
  private wasVisible = false;
  /** Where its numbers for picking begin. */
  firstId = 0;

  constructor(
    readonly of: Drawable,
    private readonly store: Store,
  ) {
    this.uniform = store.device.createBuffer({
      size: NUMBERS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  get bindings(): GPUBindGroup {
    this.bound ??= this.store.device.createBindGroup({
      layout: this.store.layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        ...SLOTS.map((slot, i) => ({
          binding: i + 1,
          resource: { buffer: this.held.get(slot)?.buffer ?? this.store.nothing },
        })),
      ],
    });
    return this.bound;
  }

  /** Null for what is drawn without. */
  get indices(): GPUBuffer | null {
    return this.index?.buffer ?? null;
  }

  get drawn(): boolean {
    const { visible, count, instances, finish } = this.of;
    return visible && count > 0 && instances > 0 && finish.alpha > 0;
  }

  /** Whether anything of it can be seen through, and whether anything can't. */
  get clear(): boolean {
    return this.of.finish.alpha < 0.999 || this.of.clearness !== null;
  }
  get solid(): boolean {
    return this.of.finish.alpha >= 0.999;
  }
  get marked(): boolean {
    return this.of.marks !== null || this.of.mark > 0;
  }

  /** Send what has changed. */
  update(firstId: number): Change {
    const { of } = this;
    this.firstId = firstId;
    const change = { scene: this.drawn !== this.wasVisible, marks: false };
    this.wasVisible = this.drawn;
    // What nobody sees can wait until it is shown.
    if (!this.drawn) return change;
    const mesh = of.kind === 'mesh';
    const sent = {
      shape: this.send('shape', of.shape),
      places: this.send('places', of.places),
      colors: this.send('colors', of.colors),
      sizes: this.send('sizes', of.sizes),
      clearness: this.send('clearness', of.clearness),
      glow: this.send('glow', of.glow),
      corners: this.send('corners', mesh && of.mixedGroups ? of.indices : null),
      indices: this.sendIndices(of.indices),
    };
    change.marks = this.send('marks', of.marks);
    const mark = this.whole[25];
    if (this.sendNumbers()) {
      if (mark !== this.whole[25]) change.marks = true;
      else change.scene = true;
    }
    if (Object.values(sent).includes(true)) change.scene = true;
    return change;
  }

  dispose(): void {
    this.uniform.destroy();
    for (const { buffer } of this.held.values()) buffer.destroy();
    this.index?.buffer.destroy();
  }

  private send(slot: Slot, column: Column | null): boolean {
    const held = this.held.get(slot);
    if (!column) {
      if (!held) return false;
      held.buffer.destroy();
      this.held.delete(slot);
      this.bound = null;
      return true;
    }
    const next = this.store.write(held ?? null, column, GPUBufferUsage.STORAGE);
    if (!next) return false;
    if (next.buffer !== held?.buffer) this.bound = null;
    this.held.set(slot, next);
    return true;
  }

  private sendIndices(column: Column | null): boolean {
    if (!column) return false;
    const next = this.store.write(this.index, column, GPUBufferUsage.INDEX);
    if (!next) return false;
    this.index = next;
    return true;
  }

  private sendNumbers(): boolean {
    const { of, numbers, whole } = this;
    const { finish } = of;
    numbers.set([...finish.color, finish.alpha], 0);
    numbers.set(finish.interior, 4);
    numbers.set(finish.border, 8);
    numbers.set(finish.board, 12);
    numbers.set([...finish.offset, finish.sizeFactor], 16);
    const flags =
      (finish.unlit ? FLAGS.unlit : 0) |
      (finish.cel ? FLAGS.cel : 0) |
      (of.twoColors ? FLAGS.twoColors : 0) |
      (finish.shrinks ? FLAGS.shrinks : 0) |
      (finish.round ? FLAGS.round : 0) |
      (finish.flat ? FLAGS.flat : 0) |
      (finish.flipped ? FLAGS.flipped : 0) |
      (of.clearness ? FLAGS.clear : 0) |
      (finish.solid ? FLAGS.solid : 0) |
      (finish.twoSided ? FLAGS.twoSided : 0) |
      (of.glow ? FLAGS.glows : 0);
    whole.set([PER[of.colorPer], PER[of.sizePer], of.groups, flags], 20);
    whole.set([this.firstId, of.marks ? EACH : of.mark, of.vertices, 0], 24);
    numbers.set([finish.roughness, finish.size, of.atlas?.fullHeight ?? 0, 0], 28);
    if (whole.every((value, i) => value === this.before[i])) return false;
    this.before.set(whole);
    this.store.device.queue.writeBuffer(this.uniform, 0, numbers);
    return true;
  }
}

/** Everything that is drawn, on the graphics card. */
export class Store {
  private readonly stored = new Map<Drawable, Stored>();
  private readonly atlases = new WeakMap<Uint8Array, { texture: GPUTexture; version: number }>();
  /** For shaders that ask for something a drawable doesn't have. */
  readonly nothing: GPUBuffer;

  constructor(
    readonly device: GPUDevice,
    readonly layout: GPUBindGroupLayout,
  ) {
    this.nothing = device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE });
  }

  /** Make the graphics card hold exactly these, in this order. */
  sync(drawables: Iterable<Drawable>): Change {
    const change = { scene: false, marks: false };
    const wanted = new Set(drawables);
    for (const [of, stored] of this.stored) {
      if (wanted.has(of)) continue;
      if (stored.drawn) change.scene = true;
      stored.dispose();
      this.stored.delete(of);
    }
    let firstId = 0;
    for (const of of wanted) {
      let stored = this.stored.get(of);
      if (!stored) this.stored.set(of, (stored = new Stored(of, this)));
      const { scene, marks } = stored.update(firstId);
      change.scene ||= scene;
      change.marks ||= marks;
      firstId += of.instances * of.groups;
    }
    return change;
  }

  get all(): Iterable<Stored> {
    return this.stored.values();
  }

  /** What the numbers that picking finds stand for, as things are now. */
  meanings(): (id: number) => Meaning | null {
    const all = Array.from(this.stored.values(), ({ of, firstId }) => {
      const { instances, groups } = of;
      return { of, firstId, instances, groups };
    });
    return (id) => {
      if (id === 0) return null;
      for (const { of, firstId, instances, groups } of all) {
        const index = id - 1 - firstId;
        if (index < 0 || index >= instances * groups) continue;
        return { of, instance: Math.floor(index / groups), group: index % groups };
      }
      return null;
    };
  }

  /** Letters are shared by many texts, so they are kept apart. */
  letters({ pixels, width, height }: Atlas, version: number): GPUTexture {
    const held = this.atlases.get(pixels);
    if (held && held.version >= version && held.texture.height >= height) return held.texture;
    const texture = this.device.createTexture({
      size: [width, height],
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture(
      { texture },
      pixels as Uint8Array<ArrayBuffer>,
      { bytesPerRow: width },
      [width, height],
    );
    held?.texture.destroy();
    this.atlases.set(pixels, { texture, version });
    return texture;
  }

  /** Null if it is there already. */
  write(held: Held | null, column: Column, usage: number): Held | null {
    const { version } = column;
    if (held && held.version === version) return null;
    const data = column.read();
    // Sizes have to be multiples of four, and at least as much as the smallest array takes.
    const size = Math.max(64, (data.byteLength + 3) & ~3);
    let buffer = held?.buffer;
    if (!buffer || buffer.size < size || buffer.size > 4 * size) {
      buffer?.destroy();
      buffer = this.device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
    }
    const even = data.byteLength & ~3;
    this.device.queue.writeBuffer(buffer, 0, data.buffer as ArrayBuffer, data.byteOffset, even);
    if (even < data.byteLength) {
      const rest = new Uint8Array(4);
      rest.set(new Uint8Array(data.buffer, data.byteOffset + even, data.byteLength - even));
      this.device.queue.writeBuffer(buffer, even, rest);
    }
    return { buffer, version };
  }

  dispose(): void {
    for (const stored of this.stored.values()) stored.dispose();
    this.stored.clear();
    this.nothing.destroy();
  }
}
