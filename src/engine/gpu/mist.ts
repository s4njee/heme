import type { Layouts } from './pipelines';
import { invert } from './matrix';

/** A cloud that is measured on a grid, such as a density map. */
export interface Mist {
  /**
   * Two bytes for each sample: how high it is, and how much of that to show. The first axis changes
   * fastest.
   */
  readonly cells: Uint8Array<ArrayBuffer>;
  readonly size: readonly [number, number, number];
  /** From sample numbers to the scene: 16 numbers, column by column. */
  readonly toScene: ArrayLike<number>;
  /** How high it has to be to be seen, from 0 to 1. */
  readonly level: number;
  /** How much one ångström of it hides. */
  readonly thickness: number;
  readonly color: Share;
  /**
   * If there are any, the second byte of each sample says where between these it is, starting at
   * `color`, and all of it is shown.
   */
  readonly others?: readonly [Share, Share];
}

type Share = readonly [red: number, green: number, blue: number];

const NUMBERS = 36;

interface Held {
  readonly texture: GPUTexture;
  readonly numbers: GPUBuffer;
  readonly bindings: GPUBindGroup;
}

/** The clouds on the graphics card. */
export class MistStore {
  private readonly held = new Map<Mist, Held>();
  private readonly smoothly: GPUSampler;

  constructor(
    private readonly device: GPUDevice,
    private readonly layouts: Layouts,
  ) {
    this.smoothly = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  /** What to draw them with. Those that aren't among them are forgotten. */
  bindingsFor(mists: readonly Mist[]): readonly GPUBindGroup[] {
    for (const [mist, { texture, numbers }] of this.held) {
      if (mists.includes(mist)) continue;
      // A frame that still uses them was sent already.
      texture.destroy();
      numbers.destroy();
      this.held.delete(mist);
    }
    return mists.map((mist) => {
      let held = this.held.get(mist);
      if (!held) this.held.set(mist, (held = this.send(mist)));
      return held.bindings;
    });
  }

  private send({ cells, size, toScene, level, thickness, color, others }: Mist): Held {
    const texture = this.device.createTexture({
      label: 'mist',
      size: [...size],
      dimension: '3d',
      format: 'rg8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const layout = { bytesPerRow: size[0] * 2, rowsPerImage: size[1] };
    this.device.queue.writeTexture({ texture }, cells, layout, size);
    const numbers = this.device.createBuffer({
      size: NUMBERS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const all = new Float32Array(NUMBERS);
    // Half a bond, or further where the samples are too far apart for that.
    const apart = Math.hypot(toScene[0]!, toScene[1]!, toScene[2]!);
    const shading = Math.max(0.7, 1.5 * apart);
    const [middle, last] = others ?? [color, color];
    all.set([...invert(toScene), ...color, others ? 1 : 0, ...middle, 1, ...last, 1]);
    all.set([...size, level, thickness, shading], 28);
    this.device.queue.writeBuffer(numbers, 0, all);
    const bindings = this.device.createBindGroup({
      layout: this.layouts.mist,
      entries: [
        { binding: 0, resource: { buffer: numbers } },
        { binding: 1, resource: texture.createView() },
        { binding: 2, resource: this.smoothly },
      ],
    });
    return { texture, numbers, bindings };
  }
}
