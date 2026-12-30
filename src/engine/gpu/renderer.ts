import { ARTS, type Drawable, type Eye, type Style } from './drawable';
import { openDevice } from './device';
import { FlowStore } from './flow';
import { LampMaps } from './lamps';
import { blurOf, LENS_PICTURES, placeInLens, throughLens } from './lens';
import { MistStore } from './mist';
import { invert, jitter, type Part, partsOf, projectionFor } from './matrix';
import { createPipelines, FORMATS, nameOf, type Pipelines } from './pipelines';
import { Sheet } from './sheet';
import type { Pass } from './shaders/passes';
import { type Change, type Meaning, Store, type Stored } from './store';

/** While nothing moves, this many pictures are averaged, each a fraction of a pixel aside. */
const PICTURES = 16;
/** Pictures larger than this are made in parts, which overlap by the margin. */
const LARGEST = 2048;
const MARGIN = 192;
/** Glow reaches further than anything else. */
const GLOWING_MARGIN = 512;
const FRAME_NUMBERS = 92;
/** The most that one picture blurs, in pixels of the page. Wider needs more pictures. */
const WIDEST_BLUR = 40;
/** How many places each pixel of a blurred picture looks at, at most. Fewer leave some grain. */
const BLURRING = { usual: 56, quick: 14 } as const;
const MARK_NUMBERS = 20;

/**
 * How many places to look at for occlusion, and how wide to blur the result. The pictures after
 * the first even each other out, so they need less of both.
 */
const LOOKS = { first: { places: 16, blur: 2 }, later: { places: 12, blur: 1 } } as const;

/** Something in a corner of the picture with a camera of its own, like the axes. */
export interface Sign {
  readonly drawables: readonly Drawable[];
  /** For a page of this size, in its pixels. */
  eye(width: number, height: number): Eye;
}

export interface Scene {
  readonly eye: Eye;
  readonly style: Style;
  readonly sign: Sign | null;
  /** Blur more roughly while things move, for graphics cards that can't keep up. */
  readonly quick?: boolean;
}

export interface PictureOptions {
  readonly width: number;
  readonly height: number;
  /** How many pixels make one of the page, which is how wide lines are drawn. */
  readonly density: number;
  readonly transparent: boolean;
  /** How many pictures to average. */
  readonly pictures?: number;
}

export interface Found extends Meaning {
  /** 1 at the near plane and 0 at the far one. */
  readonly depth: number;
}

/** What is where in the view, as found once for all of it. */
export interface Whereabouts {
  readonly width: number;
  readonly height: number;
  at(x: number, y: number): Found | null;
}

export class Renderer {
  private sheet: Sheet | null = null;
  private readonly things: Store;
  private readonly signs: Store;
  private readonly frames: GPUBuffer[] = [];
  private readonly frameGroups: GPUBindGroup[] = [];
  private readonly marks: GPUBuffer;
  private readonly smoothly: GPUSampler;
  private readonly noMask: GPUTexture;
  private readonly lamps: LampMaps;
  private readonly mists: MistStore;
  private readonly flows: FlowStore;
  /** One for each map of a lamp. */
  private readonly lampFrames: { buffer: GPUBuffer; group: GPUBindGroup }[] = [];
  private readonly presents = new Map<
    Sheet,
    { shown: GPUBindGroup; masked: boolean; glowing: boolean; flowing: boolean }
  >();
  private wasGlass = false;
  /** How many pictures the graphics card is still busy with. */
  private waiting = 0;

  private constructor(
    readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
    private readonly pipelines: Pipelines,
  ) {
    this.things = new Store(device, pipelines.layouts.thing);
    this.signs = new Store(device, pipelines.layouts.thing);
    this.lamps = new LampMaps(device, pipelines.layouts);
    this.mists = new MistStore(device, pipelines.layouts);
    this.flows = new FlowStore(device, pipelines.layouts);
    for (let i = 0; i < Object.keys(FRAME).length; i++) {
      const { buffer, group } = this.makeFrame();
      this.frames.push(buffer);
      this.frameGroups.push(group);
    }
    this.marks = device.createBuffer({
      size: MARK_NUMBERS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.smoothly = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.noMask = device.createTexture({
      size: [1, 1],
      format: FORMATS.color,
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  private makeFrame(): { buffer: GPUBuffer; group: GPUBindGroup } {
    const buffer = this.device.createBuffer({
      size: FRAME_NUMBERS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const group = this.device.createBindGroup({
      layout: this.pipelines.layouts.frame,
      entries: [{ binding: 0, resource: { buffer } }],
    });
    return { buffer, group };
  }

  static async create(canvas: HTMLCanvasElement): Promise<Renderer> {
    const device = await openDevice();
    const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!context) throw new Error('The page’s canvas is in use already.');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });
    return new Renderer(device, context, await createPipelines(device, format));
  }

  /** Send what has changed, and say what that changes in the picture. */
  sync(drawables: Iterable<Drawable>, signs: readonly Drawable[]): Change {
    const change = this.things.sync(drawables);
    if (change.scene) this.lamps.stale = true;
    if (this.signs.sync(signs).scene) change.scene = true;
    return change;
  }

  /** Whether the graphics card falls behind, so that more pictures would only add delay. */
  get busy(): boolean {
    return this.waiting > 1;
  }

  /**
   * Draw the view: a new picture after a change, or a better one if there was none. False if it
   * is as good as it gets.
   */
  draw(scene: Scene, change: Change, density: number): boolean {
    const { canvas } = this.context;
    const { width, height } = canvas;
    if (width === 0 || height === 0) return false;
    if (this.sheet?.width !== width || this.sheet.height !== height) {
      if (this.sheet) this.presents.delete(this.sheet);
      this.sheet?.dispose();
      this.sheet = new Sheet(this.device, this.pipelines.layouts, width, height);
    }
    const { sheet } = this;
    if (change.scene) sheet.pictures = 0;
    if (change.scene || change.marks) sheet.masks = 0;
    const marked = this.hasMarks(scene.style);
    const most = scene.eye.lens ? LENS_PICTURES : PICTURES;
    const unfinished = sheet.pictures < most || (marked && sheet.masks < PICTURES);
    if (!unfinished && !change.marks && !scene.style.flow?.moving) return false;

    const part = { x: 0, y: 0, width, height, of: { width, height } };
    const commands = this.device.createCommandEncoder();
    if (sheet.pictures < most) {
      this.setScene(scene, part, density, sheet.pictures, false, most);
      this.setSign(scene, part, density, sheet.pictures);
      this.drawPicture(commands, sheet, scene);
    } else if (marked && sheet.masks < PICTURES) {
      this.setScene(scene, part, density, sheet.masks, false, most);
    }
    if (marked && sheet.masks < PICTURES) this.drawMask(commands, sheet);
    this.setMarks(scene.style, marked, sheet.pictures === 1, density);
    const view = this.context.getCurrentTexture().createView();
    const flowing = this.drawFlow(commands, sheet, scene, part, density);
    const glowing = this.spread(commands, sheet, scene.style, density);
    this.present(commands, sheet, view, this.pipelines.present, { marked, glowing, flowing });
    this.submit(commands);
    return true;
  }

  private submit(commands: GPUCommandEncoder): void {
    this.device.queue.submit([commands.finish()]);
    this.waiting++;
    const done = () => void this.waiting--;
    this.device.queue.onSubmittedWorkDone().then(done, done);
  }

  private hasMarks({ marks }: Style): boolean {
    if (!marks) return false;
    for (const one of this.things.all) if (one.drawn && one.marked) return true;
    return false;
  }

  /** A picture that isn't on the page: four bytes for each pixel, from the top left. */
  async picture(scene: Scene, options: PictureOptions): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const { width, height, density, transparent } = options;
    const { pictures = scene.eye.lens ? LENS_PICTURES : PICTURES } = options;
    const out = new Uint8ClampedArray(width * height * 4);
    const margin = scene.style.art === 'neon' ? GLOWING_MARGIN : MARGIN;
    const parts = partsOf({ width, height }, LARGEST, margin);
    const whole = parts.length > 1 ? this.lookOver(scene, width, height) : null;
    for (const { part, keep } of parts) {
      const sheet = new Sheet(
        this.device,
        this.pipelines.layouts,
        part.width,
        part.height,
        whole?.createView(),
      );
      try {
        for (let i = 0; i < pictures; i++) {
          this.setScene(scene, part, density, i, transparent, pictures);
          this.setSign(scene, part, density, i);
          const commands = this.device.createCommandEncoder();
          this.drawPicture(commands, sheet, scene);
          this.device.queue.submit([commands.finish()]);
        }
        this.setMarks(scene.style, false, pictures === 1, density);
        const pixels = await this.develop(sheet, scene, part, density);
        for (let y = 0; y < keep.height; y++) {
          const from = ((y + keep.y - part.y) * part.width + keep.x - part.x) * 4;
          const row = pixels.subarray(from, from + keep.width * 4);
          out.set(row, ((y + keep.y) * width + keep.x) * 4);
        }
      } finally {
        this.presents.delete(sheet);
        sheet.dispose();
      }
    }
    whole?.destroy();
    if (transparent) divideByAlpha(out);
    return out;
  }

  /**
   * The depths of all of a picture that is made in parts. Dark hollows and shadows can come from
   * further away than the parts overlap, and without this there would be a line between them.
   */
  private lookOver({ eye, style }: Scene, width: number, height: number): GPUTexture {
    const factor = Math.min(1, LARGEST / Math.max(width, height));
    const [w, h] = [Math.ceil(width * factor), Math.ceil(height * factor)];
    const depth = this.device.createTexture({
      size: [w, h],
      format: FORMATS.depth,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const part = { x: 0, y: 0, width: w, height: h, of: { width: w, height: h } };
    this.setFrame(FRAME.whole, { eye, style }, part, 1, 0, false);
    const isGlass = glassIn(style);
    const commands = this.device.createCommandEncoder();
    const pass = commands.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: deep(depth.createView()),
    });
    pass.setBindGroup(0, this.frameGroups[FRAME.whole]!);
    this.drawThings(pass, 'shadow', (one) => one.solid && !isGlass(one));
    pass.end();
    this.device.queue.submit([commands.finish()]);
    return depth;
  }

  private async develop(
    sheet: Sheet,
    scene: Scene,
    part: Part,
    density: number,
  ): Promise<Uint8Array> {
    const { width, height } = sheet;
    const target = this.device.createTexture({
      size: [width, height],
      format: FORMATS.color,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    const commands = this.device.createCommandEncoder();
    const flowing = this.drawFlow(commands, sheet, scene, part, density);
    const glowing = this.spread(commands, sheet, scene.style, density);
    const { develop } = this.pipelines;
    this.present(commands, sheet, target.createView(), develop, {
      marked: false,
      glowing,
      flowing,
    });
    const read = this.copyOut(commands, target, 4);
    this.device.queue.submit([commands.finish()]);
    try {
      return new Uint8Array(await read());
    } finally {
      target.destroy();
    }
  }

  /** Copy a texture to where the page can read it, without the gaps between its rows. */
  private copyOut(commands: GPUCommandEncoder, texture: GPUTexture, bytes: number) {
    const { width, height } = texture;
    const bytesPerRow = Math.ceil((width * bytes) / 256) * 256;
    const buffer = this.device.createBuffer({
      size: bytesPerRow * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    commands.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height]);
    return async (): Promise<ArrayBuffer> => {
      try {
        await buffer.mapAsync(GPUMapMode.READ);
        const mapped = new Uint8Array(buffer.getMappedRange());
        if (bytesPerRow === width * bytes) return mapped.slice().buffer;
        const out = new Uint8Array(width * height * bytes);
        for (let y = 0; y < height; y++) {
          const row = mapped.subarray(y * bytesPerRow, y * bytesPerRow + width * bytes);
          out.set(row, y * width * bytes);
        }
        return out.buffer;
      } finally {
        buffer.destroy();
      }
    };
  }

  /** Look once at what is where. The answer is good until something moves. */
  async map({ eye, style }: Scene, width: number, height: number): Promise<Whereabouts> {
    const size = [width, height];
    const usage = GPUTextureUsage.RENDER_ATTACHMENT;
    const target = this.device.createTexture({
      size,
      format: FORMATS.id,
      usage: usage | GPUTextureUsage.COPY_SRC,
    });
    const depth = this.device.createTexture({ size, format: FORMATS.depth, usage });
    const part = { x: 0, y: 0, width, height, of: { width, height } };
    this.setFrame(FRAME.ids, { eye, style }, part, 1, 0, false);
    const commands = this.device.createCommandEncoder();
    const pass = commands.beginRenderPass({
      colorAttachments: [fresh(target.createView())],
      depthStencilAttachment: { ...deep(depth.createView()), depthStoreOp: 'discard' },
    });
    pass.setBindGroup(0, this.frameGroups[FRAME.ids]!);
    this.drawThings(pass, 'id', (one) => one.of.pickable);
    pass.end();
    const read = this.copyOut(commands, target, 8);
    this.device.queue.submit([commands.finish()]);
    // What the numbers mean can change while waiting for them.
    const meanings = this.things.meanings();
    try {
      const numbers = new Uint32Array(await read());
      const depths = new Float32Array(numbers.buffer);
      return {
        width,
        height,
        at: (x, y) => {
          if (x < 0 || y < 0 || x >= width || y >= height) return null;
          const index = (y * width + x) * 2;
          const found = meanings(numbers[index]!);
          return found && { ...found, depth: depths[index + 1]! };
        },
      };
    } finally {
      target.destroy();
      depth.destroy();
    }
  }

  // ── The passes ───────────────────────────────────────────────────────────

  /** One picture, added to the average on the sheet. */
  private drawPicture(commands: GPUCommandEncoder, sheet: Sheet, { eye, style, sign }: Scene) {
    const { pipelines } = this;
    this.drawLamps(commands, style);
    const frame = this.frameGroups[FRAME.scene]!;
    const solid = commands.beginRenderPass({
      colorAttachments: [fresh(sheet.view('color')), fresh(sheet.view('normal'))],
      depthStencilAttachment: deep(sheet.view('depth')),
    });
    solid.setBindGroup(0, frame);
    const isGlass = glassIn(style);
    this.drawThings(solid, 'solid', (one) => one.solid && !isGlass(one));
    solid.end();

    const onSheet = (
      to: GPUTextureView,
      pipeline: GPURenderPipeline,
      groups: readonly GPUBindGroup[],
      keep = false,
    ) => {
      const pass = commands.beginRenderPass({ colorAttachments: [keep ? kept(to) : fresh(to)] });
      pass.setPipeline(pipeline);
      groups.forEach((group, i) => pass.setBindGroup(i, group));
      return pass;
    };
    const finish = (pass: GPURenderPassEncoder) => {
      pass.draw(3);
      pass.end();
    };

    const veil = this.veilOf(style);
    const blurred = !!eye.lens;
    if (veil.closed || veil.lined || ((blurred || style.flow) && veil.shown)) {
      const pass = commands.beginRenderPass({
        colorAttachments: [fresh(sheet.view('front')), fresh(sheet.view('frontNormal'))],
        depthStencilAttachment: deep(sheet.view('frontDepth')),
      });
      pass.setBindGroup(0, frame);
      pass.setBindGroup(2, sheet.read('depth', 'depth'));
      this.drawThings(pass, 'front', (one) => one.clear && !isGlass(one));
      pass.end();
    }

    const left = sheet.read('left', 'color', 'normal', 'depth', 'whole');
    if (style.occlusion) {
      const pipeline = veil.closed ? pipelines.veiledOcclusion : pipelines.occlusion;
      const around = veil.closed
        ? sheet.read('around', 'depth', 'frontDepth', 'front')
        : sheet.read('around', 'depth', 'noDepth', 'none');
      const hollows = (
        of: GPUBindGroup,
        rough: 'rough' | 'frontRough',
        open: 'open' | 'frontOpen',
      ) => {
        finish(onSheet(sheet.view(rough), pipeline, [frame, of, around]));
        finish(onSheet(sheet.view(open), pipelines.blur, [frame, of, sheet.read('one', rough)]));
      };
      hollows(left, 'rough', 'open');
      if (veil.closed) {
        hollows(
          sheet.read('left', 'front', 'frontNormal', 'frontDepth', 'whole'),
          'frontRough',
          'frontOpen',
        );
      }
    }
    const open = sheet.read('one', 'open');
    finish(
      onSheet(sheet.view('picture'), pipelines.shade, [frame, left, open, this.lamps.bindings]),
    );

    // What can be seen through is laid over the mist, so that mist can be inside a surface.
    this.mists.bindingsFor(style.mists).forEach((mist, i) => {
      const groups = [frame, mist, this.lamps.bindings, sheet.read('depth', 'depth')];
      finish(onSheet(sheet.view('mist'), pipelines.mist, groups, i > 0));
    });
    if (style.mists.length > 0) {
      const mist = sheet.read('overMist', 'mist', 'depth');
      finish(onSheet(sheet.view('picture'), pipelines.overMist, [frame, mist], true));
    }

    if (veil.shown) {
      const pass = commands.beginRenderPass({
        colorAttachments: [
          fresh(sheet.view('through')),
          { ...fresh(sheet.view('hidden')), clearValue: [1, 1, 1, 1] },
        ],
        depthStencilAttachment: { view: sheet.view('depth'), depthReadOnly: true },
      });
      pass.setBindGroup(0, frame);
      pass.setBindGroup(2, this.lamps.bindings);
      this.drawThings(pass, 'clear', (one) => one.clear && !isGlass(one));
      pass.end();
      const nearest = veil.closed || veil.lined;
      const over = sheet.read(
        'over',
        ...(['through', 'hidden', 'depth'] as const),
        nearest ? 'frontDepth' : 'noDepth',
        nearest ? 'front' : 'none',
        veil.closed ? 'frontOpen' : 'none',
      );
      finish(onSheet(sheet.view('picture'), pipelines.over, [frame, over], true));
    }

    const glazed = [...this.things.all].some((one) => one.drawn && isGlass(one));
    const clearly = glazed ? 'glazed' : 'picture';
    if (glazed) {
      const nearest = commands.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: deep(sheet.view('glassDepth')),
      });
      nearest.setBindGroup(0, frame);
      this.drawThings(nearest, 'shadow', isGlass);
      nearest.end();
      const pass = commands.beginRenderPass({
        colorAttachments: [
          fresh(sheet.view('shine')),
          { ...fresh(sheet.view('tint')), clearValue: [1, 1, 1, 1] },
          fresh(sheet.view('bend')),
        ],
        depthStencilAttachment: { view: sheet.view('depth'), depthReadOnly: true },
      });
      pass.setBindGroup(0, frame);
      pass.setBindGroup(2, this.lamps.bindings);
      pass.setBindGroup(3, sheet.read('depth', 'glassDepth'));
      this.drawThings(pass, 'glass', isGlass);
      pass.end();
      const layers = sheet.read('glaze', 'picture', 'shine', 'tint', 'bend');
      finish(onSheet(sheet.view('glazed'), pipelines.glaze, [frame, layers]));
    }

    const picture = blurred ? 'lensed' : clearly;
    if (blurred) {
      const nearest = glazed ? 'glassDepth' : veil.shown ? 'frontDepth' : 'noDepth';
      const through = sheet.read('lens', clearly, 'depth', nearest);
      finish(onSheet(sheet.view('lensed'), pipelines.lens, [frame, through]));
    }

    // Texts are there to be read, so they stay sharp.
    if ([...this.things.all].some((one) => one.drawn && one.of.kind === 'text')) {
      const pass = commands.beginRenderPass({
        colorAttachments: [kept(sheet.view(picture))],
        depthStencilAttachment: { ...deep(sheet.view('depth')), depthLoadOp: 'load' },
      });
      pass.setBindGroup(0, this.frameGroups[blurred ? FRAME.words : FRAME.scene]!);
      this.drawTexts(pass, this.things);
      pass.end();
    }

    if (sign) {
      const pass = commands.beginRenderPass({
        colorAttachments: [kept(sheet.view(picture))],
        depthStencilAttachment: { ...deep(sheet.view('signDepth')), depthStoreOp: 'discard' },
      });
      pass.setBindGroup(0, this.frameGroups[FRAME.sign]!);
      this.drawThings(pass, 'plain', (one) => one.of.kind === 'mesh', this.signs);
      this.drawTexts(pass, this.signs);
      pass.end();
    }

    sheet.pictures++;
    this.average(commands, sheet.view('sum'), sheet.read('one', picture), sheet.pictures);
  }

  /** What is in the way of each lamp. Lines and points are too thin to matter. */
  private drawLamps(commands: GPUCommandEncoder, style: Style): void {
    // Light goes through glass, but not through the same thing in another look.
    const isGlass = glassIn(style);
    const glass = style.art === 'glass';
    if (glass !== this.wasGlass) this.lamps.stale = true;
    this.wasGlass = glass;
    this.lamps.update(style.lamps, (map, eye, size, index) => {
      const { buffer, group } = (this.lampFrames[index] ??= this.makeFrame());
      const part = { x: 0, y: 0, width: size, height: size, of: { width: size, height: size } };
      this.writeFrame(buffer, { eye, style }, part, 1, 0, false);
      const pass = commands.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: deep(map),
      });
      pass.setBindGroup(0, group);
      this.drawThings(
        pass,
        'shadow',
        (one) => one.of.kind !== 'lines' && one.of.kind !== 'points' && !isGlass(one),
      );
      pass.end();
    });
  }

  /** Whether there is anything to see through, and whether it gets dark hollows and lines. */
  private veilOf(style: Style) {
    const { occlusion, outline } = style;
    const isGlass = glassIn(style);
    const clear = [...this.things.all].filter(
      (one) => one.drawn && one.clear && one.of.kind !== 'text' && !isGlass(one),
    );
    const shown = clear.length > 0;
    const { clearest } = occlusion ?? { clearest: 0 };
    const closed = clear.some(({ of }) => of.leastClear < clearest);
    return { shown, closed, lined: shown && outline !== null };
  }

  /** Where the marks are, seen through everything else. */
  private drawMask(commands: GPUCommandEncoder, sheet: Sheet): void {
    const pass = commands.beginRenderPass({
      colorAttachments: [fresh(sheet.view('mask'))],
      depthStencilAttachment: { ...deep(sheet.view('maskDepth')), depthStoreOp: 'discard' },
    });
    pass.setBindGroup(0, this.frameGroups[FRAME.scene]!);
    pass.setBindGroup(2, sheet.read('depth', 'depth'));
    this.drawThings(pass, 'mark', (one) => one.marked);
    pass.end();
    sheet.masks++;
    this.average(commands, sheet.view('maskSum'), sheet.read('one', 'mask'), sheet.masks);
  }

  /** Mix picture number `count` into the average of those before it. */
  private average(
    commands: GPUCommandEncoder,
    to: GPUTextureView,
    picture: GPUBindGroup,
    count: number,
  ): void {
    const pass = commands.beginRenderPass({ colorAttachments: [kept(to)] });
    pass.setPipeline(this.pipelines.average);
    pass.setBlendConstant([1 / count, 1 / count, 1 / count, 1 / count]);
    pass.setBindGroup(0, picture);
    pass.draw(3);
    pass.end();
  }

  /** Lines that shine, in a picture of their own. False if there are none. */
  private drawFlow(
    commands: GPUCommandEncoder,
    sheet: Sheet,
    { eye, style }: Scene,
    part: Part,
    density: number,
  ): boolean {
    if (!style.flow) {
      this.flows.forget();
      return false;
    }
    const { lines, round } = style.flow;
    // One picture has to do, so it has all of the lens's blur.
    this.setFrame(FRAME.flow, { eye, style }, part, density, 0, false, 1);
    const veiled = this.veilOf(style).shown;
    const pass = commands.beginRenderPass({ colorAttachments: [fresh(sheet.view('flow'))] });
    pass.setPipeline(this.pipelines.flow);
    pass.setBindGroup(0, this.frameGroups[FRAME.flow]!);
    pass.setBindGroup(1, this.flows.bindingsFor(lines, round));
    pass.setBindGroup(
      2,
      veiled
        ? sheet.read('around', 'depth', 'frontDepth', 'front')
        : sheet.read('around', 'depth', 'noDepth', 'none'),
    );
    pass.draw(6 * (lines.points.length / 8 - 1));
    pass.end();
    return true;
  }

  /** Let what shines light up what is around it on the picture. False if nothing does. */
  private spread(
    commands: GPUCommandEncoder,
    sheet: Sheet,
    { art, flow }: Style,
    density: number,
  ): boolean {
    if (art !== 'neon') return false;
    const { shining, shiningToo, smaller, larger } = this.pipelines;
    const run = (
      from: Parameters<Sheet['view']>[0],
      to: Parameters<Sheet['view']>[0],
      pipeline: GPURenderPipeline,
      more = false,
    ) => {
      const view = sheet.view(to);
      const pass = commands.beginRenderPass({
        colorAttachments: [more ? kept(view) : fresh(view)],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, sheet.readSoftly(from, this.smoothly));
      pass.draw(3);
      pass.end();
    };
    // As wide on the page whatever its density is.
    const most = Math.min(Math.max(Math.round(Math.log2(density * 36)), 3), 7);
    const levels = (['glow1', 'glow2', 'glow3', 'glow4', 'glow5', 'glow6', 'glow7'] as const).slice(
      0,
      most,
    );
    run('sum', levels[0]!, shining);
    if (flow) run('flow', levels[0]!, shiningToo, true);
    for (let i = 1; i < most; i++) run(levels[i - 1]!, levels[i]!, smaller);
    for (let i = most - 1; i > 0; i--) run(levels[i]!, levels[i - 1]!, larger, true);
    return true;
  }

  private present(
    commands: GPUCommandEncoder,
    sheet: Sheet,
    to: GPUTextureView,
    pipeline: GPURenderPipeline,
    { marked: masked, glowing, flowing }: { marked: boolean; glowing: boolean; flowing: boolean },
  ): void {
    let bound = this.presents.get(sheet);
    if (bound?.masked !== masked || bound.glowing !== glowing || bound.flowing !== flowing) {
      const mask = masked ? sheet.view('maskSum') : this.noMask.createView();
      const shown = this.device.createBindGroup({
        layout: this.pipelines.layouts.present,
        entries: [
          { binding: 0, resource: { buffer: this.marks } },
          { binding: 1, resource: sheet.view('sum') },
          { binding: 2, resource: mask },
          { binding: 3, resource: this.smoothly },
          { binding: 4, resource: glowing ? sheet.view('glow1') : this.noMask.createView() },
          { binding: 5, resource: flowing ? sheet.view('flow') : this.noMask.createView() },
        ],
      });
      this.presents.set(sheet, (bound = { shown, masked, glowing, flowing }));
    }
    const pass = commands.beginRenderPass({ colorAttachments: [fresh(to)] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bound.shown);
    pass.draw(3);
    pass.end();
  }

  private drawThings(
    pass: GPURenderPassEncoder,
    name: Pass,
    which: (one: Stored) => boolean,
    store = this.things,
  ): void {
    for (const one of store.all) {
      const { kind, mixedGroups, count, instances } = one.of;
      if (kind === 'text' || !one.drawn || !which(one)) continue;
      const mixed = kind === 'mesh' && mixedGroups && (name === 'mark' || name === 'id');
      pass.setPipeline(this.pipelines.things.get(nameOf(kind, name, mixed))!);
      pass.setBindGroup(1, one.bindings);
      if (kind !== 'mesh' || mixed) {
        pass.draw(count * CORNERS[kind], instances);
      } else if (one.indices) {
        pass.setIndexBuffer(one.indices, 'uint32');
        pass.drawIndexed(count, instances);
      }
    }
  }

  private drawTexts(pass: GPURenderPassEncoder, store: Store): void {
    for (const one of store.all) {
      const { kind, atlas, atlasVersion, count, instances } = one.of;
      if (kind !== 'text' || !one.drawn || !atlas || !one.indices) continue;
      pass.setPipeline(this.pipelines.text);
      pass.setBindGroup(1, one.bindings);
      pass.setBindGroup(2, this.lettersOf(store.letters(atlas, atlasVersion)));
      pass.setIndexBuffer(one.indices, 'uint32');
      pass.drawIndexed(count, instances);
    }
  }

  private readonly letters = new WeakMap<GPUTexture, GPUBindGroup>();

  private lettersOf(texture: GPUTexture): GPUBindGroup {
    let group = this.letters.get(texture);
    if (!group) {
      group = this.device.createBindGroup({
        layout: this.pipelines.layouts.letters,
        entries: [
          { binding: 0, resource: texture.createView() },
          { binding: 1, resource: this.smoothly },
        ],
      });
      this.letters.set(texture, group);
    }
    return group;
  }

  // ── Numbers for the shaders ──────────────────────────────────────────────

  private setSign(scene: Scene, part: Part, density: number, turn: number): void {
    const { sign, style } = scene;
    if (!sign) return;
    const eye = sign.eye(part.of.width / density, part.of.height / density);
    this.setFrame(FRAME.sign, { eye, style: { ...style, fog: false } }, part, density, turn, false);
  }

  /** The frame for the scene, seen through the next place in the lens if there is one. */
  private setScene(
    scene: Scene,
    part: Part,
    density: number,
    turn: number,
    transparent: boolean,
    /** How many pictures there will be. */
    most: number,
  ): void {
    const { eye } = scene;
    const { lens } = eye;
    if (!lens) return this.setFrame(FRAME.scene, scene, part, density, turn, transparent);
    this.setFrame(FRAME.words, scene, part, density, turn, transparent);
    const { x, y, rest } = placeInLens(turn, most);
    const moved = throughLens(eye, lens, x * lens.radius, y * lens.radius);
    this.setFrame(FRAME.scene, { ...scene, eye: moved }, part, density, turn, transparent, rest);
  }

  private setFrame(index: number, ...rest: FrameArgs): void {
    this.writeFrame(this.frames[index]!, ...rest);
  }

  private writeFrame(
    buffer: GPUBuffer,
    { eye, style, quick }: Omit<Scene, 'sign'>,
    part: Part,
    density: number,
    turn: number,
    transparent: boolean,
    /** How much of the lens's blur is left for this picture to do. */
    rest = 0,
  ): void {
    const projection = projectionFor(eye.projection, part, jitter(turn));
    const { light, background, occlusion, shadows, outline, art } = style;
    const looks = turn === 0 ? LOOKS.first : LOOKS.later;
    const lines = outline ? Math.max(1, Math.round(density)) : 0;
    const numbers = Float32Array.of(
      ...Array.from(eye.view),
      ...projection,
      ...invert(projection),
      ...[part.width, part.height, density, eye.orthographic ? 1 : 0],
      ...[eye.near, eye.far, eye.fogNear, Math.max(eye.fogFar, eye.fogNear + 1e-3)],
      ...[...light, style.direct],
      ...[...background, transparent ? 1 : 0],
      ...[style.ambient, style.celSteps, turn, style.fog ? 1 : 0],
      ...[occlusion?.radius ?? 0, occlusion?.strength ?? 0, looks.places, looks.blur],
      ...[shadows?.steps ?? 0, shadows?.distance ?? 0, this.veilOf(style).closed ? 1 : 0, 0],
      ...[...(outline?.color ?? [0, 0, 0]), lines],
      ...[(outline?.threshold ?? 0) * density, ARTS.indexOf(art), part.x, part.y],
      ...[part.of.width, part.of.height, 0, 0],
      ...blurOf(eye, (projection[5]! * part.height) / 2, rest, WIDEST_BLUR * density),
      BLURRING[quick && turn === 0 ? 'quick' : 'usual'],
    );
    this.device.queue.writeBuffer(buffer, 0, numbers);
  }

  private setMarks({ marks, art }: Style, marked: boolean, smooth: boolean, density: number): void {
    const wide = Math.max(1, Math.round(density));
    const { pointed, selected } = marks ?? { pointed: null, selected: null };
    const none = [0, 0, 0, 0];
    const numbers = Float32Array.of(
      ...(pointed ? [...pointed.tint, pointed.strength] : none),
      ...(selected ? [...selected.tint, selected.strength] : none),
      ...(pointed ? [...pointed.edge, wide] : none),
      ...(selected ? [...selected.edge, wide] : none),
      ...[marks?.hidden ?? 0, marked ? 1 : 0, smooth ? 1 : 0, art === 'neon' ? GLOW : 0],
    );
    this.device.queue.writeBuffer(this.marks, 0, numbers);
  }

  dispose(): void {
    this.context.unconfigure();
    // This also frees everything that was made with it.
    this.device.destroy();
  }
}

type FrameArgs = [
  scene: Omit<Scene, 'sign'>,
  part: Part,
  density: number,
  turn: number,
  transparent: boolean,
  rest?: number,
];

/** Ribbons and surfaces are made of glass, but atoms and bonds aren't. */
const glassIn =
  ({ art }: Style) =>
  ({ of }: Stored): boolean =>
    art === 'glass' && of.kind === 'mesh';

/** How much light spreads in neon. */
const GLOW = 0.55;

/** What each of the buffers with a camera is for. */
const FRAME = { scene: 0, ids: 1, sign: 2, words: 3, whole: 4, flow: 5 } as const;

const CORNERS = { spheres: 6, cylinders: 12, mesh: 1, lines: 6, points: 6 } as const;

const fresh = (view: GPUTextureView): GPURenderPassColorAttachment => ({
  view,
  loadOp: 'clear',
  storeOp: 'store',
  clearValue: [0, 0, 0, 0],
});

const kept = (view: GPUTextureView): GPURenderPassColorAttachment => ({
  view,
  loadOp: 'load',
  storeOp: 'store',
});

const deep = (view: GPUTextureView): GPURenderPassDepthStencilAttachment => ({
  view,
  depthLoadOp: 'clear',
  depthStoreOp: 'store',
  depthClearValue: 0,
});

/** Image files hold colours as they are, not multiplied with how opaque they are. */
function divideByAlpha(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3]!;
    if (alpha === 0 || alpha === 255) continue;
    for (let c = 0; c < 3; c++) pixels[i + c] = (pixels[i + c]! * 255) / alpha;
  }
}
