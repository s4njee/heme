import { type Eye, type Lamps, MOST_LAMPS } from './drawable';
import { FORMATS, type Layouts } from './pipelines';

/** The maps begin this far from the lamp, and the light ends where they do, in ångströms. */
const [NEAR, FAR] = [0.4, 45];
/** How wide a lamp is, which decides how soft its shadows are. */
const SIZE = 1.6;
/** Many lamps have smaller maps, so that all of them take about as much memory. */
const [LARGE, SMALL] = [512, 256];
const NUMBERS = 8 + MOST_LAMPS * 4;
/** Maps overlap a little at their edges. As in shaders/lamps.ts. */
const WIDER = 1.02;

const DIRECTIONS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

type Place = Lamps['places'][number];

/** The six ways to look from a lamp, which together see everything. */
export function facesFrom([x, y, z]: Place): Eye[] {
  const [scale, depth] = [1 / WIDER, FAR - NEAR];
  // prettier-ignore
  const projection = [
    scale, 0, 0, 0,
    0, scale, 0, 0,
    0, 0, -(FAR + NEAR) / depth, -1,
    0, 0, (-2 * FAR * NEAR) / depth, 0,
  ];
  return DIRECTIONS.map(([a, b, c]) => {
    const up = b === 0 ? ([0, 1, 0] as const) : ([0, 0, 1] as const);
    const right = [b * up[2] - c * up[1], c * up[0] - a * up[2], a * up[1] - b * up[0]] as const;
    const back = [-a, -b, -c] as const;
    const from = (axis: readonly [number, number, number]) =>
      -(axis[0] * x + axis[1] * y + axis[2] * z);
    const view = [
      ...[right[0], up[0], back[0], 0],
      ...[right[1], up[1], back[1], 0],
      ...[right[2], up[2], back[2], 0],
      ...[from(right), from(up), from(back), 1],
    ];
    const eye = { view, projection, orthographic: false, near: NEAR, far: FAR };
    return { ...eye, fogNear: FAR, fogFar: 2 * FAR };
  });
}

/** The lamps on the graphics card, with a map for each of what is in the way of its light. */
export class LampMaps {
  /** Whether something has changed since the maps were made. The camera doesn't matter to them. */
  stale = true;
  private readonly uniform: GPUBuffer;
  private readonly nearer: GPUSampler;
  private before: Lamps | null = null;
  private maps: GPUTexture;
  private bound: GPUBindGroup;

  constructor(
    private readonly device: GPUDevice,
    private readonly layouts: Layouts,
  ) {
    this.uniform = device.createBuffer({
      size: NUMBERS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // Nearer is more, as everywhere here.
    this.nearer = device.createSampler({
      compare: 'greater-equal',
      magFilter: 'linear',
      minFilter: 'linear',
    });
    this.maps = this.mapsFor(0);
    this.bound = this.bind();
  }

  /** What shaders read. */
  get bindings(): GPUBindGroup {
    return this.bound;
  }

  /** Bring the lamps up to date. `draw` is called for each map that has to be made again. */
  update(
    lamps: Lamps | null,
    draw: (map: GPUTextureView, eye: Eye, size: number, index: number) => void,
  ): void {
    const moved = JSON.stringify(lamps?.places) !== JSON.stringify(this.before?.places);
    if (lamps !== this.before) this.send(lamps);
    this.before = lamps;
    if (!lamps || !(moved || this.stale)) return;
    this.stale = false;
    const layers = lamps.places.length * 6;
    if (this.maps.depthOrArrayLayers !== layers) {
      this.maps.destroy();
      this.maps = this.mapsFor(layers);
      this.bound = this.bind();
    }
    lamps.places.flatMap(facesFrom).forEach((eye, index) => {
      const map = this.maps.createView({
        dimension: '2d',
        baseArrayLayer: index,
        arrayLayerCount: 1,
      });
      draw(map, eye, this.maps.width, index);
    });
  }

  private send(lamps: Lamps | null): void {
    const numbers = new Float32Array(NUMBERS);
    if (lamps) {
      numbers.set([...lamps.color, lamps.strength, lamps.places.length, SIZE, NEAR, FAR]);
      lamps.places.forEach((place, i) => {
        numbers.set([...place, lamps.shares?.[i] ?? 1], 8 + i * 4);
      });
    }
    this.device.queue.writeBuffer(this.uniform, 0, numbers);
  }

  private mapsFor(layers: number): GPUTexture {
    const size = layers === 0 ? 1 : layers <= 24 ? LARGE : SMALL;
    return this.device.createTexture({
      label: 'lamps',
      size: [size, size, Math.max(6, layers)],
      format: FORMATS.depth,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  private bind(): GPUBindGroup {
    return this.device.createBindGroup({
      layout: this.layouts.lamps,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: this.maps.createView({ dimension: '2d-array' }) },
        { binding: 2, resource: this.nearer },
      ],
    });
  }
}
