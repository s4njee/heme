import type { Rgb } from './drawable';
import type { Layouts } from './pipelines';

/** Lines that shine, with sparks going along them, such as those of an electric field. */
export interface Flow {
  /** Eight numbers for each point, as `shaders/flow.ts` reads them. */
  readonly points: Float32Array<ArrayBuffer>;
  /** For the lowest value, the middle and the highest. */
  readonly colors: readonly [low: Rgb, middle: Rgb, high: Rgb];
}

/** How far apart the sparks on a line are, in what the points count as their way. */
export const SPARKS_APART = 24;

const NUMBERS = 16;

/** The lines on the graphics card. */
export class FlowStore {
  private readonly numbers: GPUBuffer;
  private held: { flow: Flow; buffer: GPUBuffer; bindings: GPUBindGroup } | null = null;

  constructor(
    private readonly device: GPUDevice,
    private readonly layouts: Layouts,
  ) {
    this.numbers = device.createBuffer({
      size: NUMBERS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  /** What to draw them with, `round` being how far the sparks are on their way to the next. */
  bindingsFor(flow: Flow, round: number): GPUBindGroup {
    const [low, middle, high] = flow.colors;
    const all = [...low, round, ...middle, SPARKS_APART, ...high, 0, 0, 0, 0, 0];
    this.device.queue.writeBuffer(this.numbers, 0, Float32Array.from(all));
    if (this.held?.flow.points !== flow.points) {
      this.forget();
      const buffer = this.device.createBuffer({
        label: 'flow',
        size: flow.points.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buffer, 0, flow.points);
      const bindings = this.device.createBindGroup({
        layout: this.layouts.flow,
        entries: [
          { binding: 0, resource: { buffer: this.numbers } },
          { binding: 1, resource: { buffer } },
        ],
      });
      this.held = { flow, buffer, bindings };
    }
    return this.held!.bindings;
  }

  forget(): void {
    // A frame that still uses it was sent already.
    this.held?.buffer.destroy();
    this.held = null;
  }
}
