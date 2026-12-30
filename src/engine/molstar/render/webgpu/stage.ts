import type { Art, Lamps } from '../../../gpu/drawable';
import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import type { Loci } from 'molstar/lib/mol-model/loci';
import { PluginContainer } from 'molstar/lib/mol-plugin/container';
import type { PluginContext } from 'molstar/lib/mol-plugin/context';
import { debounceTime, type Subscription } from 'rxjs';
import { Renderer } from '../../../gpu/renderer';
import type { Representation } from 'molstar/lib/mol-repr/representation';
import type { FlowWanted, LensWanted, MistWanted, Part, Size, Stage } from '../stage';
import { GpuCanvas } from './canvas';

/** The parts of a plugin that Mol* fills in itself when it draws with WebGL. */
type Fillable = {
  -readonly [K in 'canvas3d' | 'canvas3dContext']: PluginContext[K];
};

/** How many pictures each frame of a film is averaged from. */
const FILM_PICTURES = 4;

/** Draws with WebGPU, by our own renderer. */
export class GpuStage implements Stage {
  readonly pictureCamera = new Camera();
  private readonly resizes: Subscription[];

  /** Rejects if this browser can't do it, and then `host` is as it was. */
  static async mount(plugin: PluginContext, host: HTMLElement, onLost: () => void): Promise<Stage> {
    const { canvas, parent } = new PluginContainer();
    if (!canvas) throw new Error('There is no canvas to draw on.');
    const renderer = await Renderer.create(canvas);
    host.append(parent);
    return new GpuStage(
      plugin,
      new GpuCanvas(canvas, renderer, plugin.spec.canvas3d ?? {}),
      parent,
      onLost,
    );
  }

  private constructor(
    plugin: PluginContext,
    readonly canvas: GpuCanvas,
    private readonly parent: HTMLElement,
    onLost: () => void,
  ) {
    plugin.layout.setRoot(parent);
    const fillable = plugin as Fillable;
    fillable.canvas3d = canvas as unknown as Canvas3D;
    fillable.canvas3dContext = {
      canvas: canvas.canvas,
      pixelScale: 1,
      syncPixelScale() {},
      dispose() {},
    } as unknown as PluginContext['canvas3dContext'];
    const { interaction } = plugin.behaviors;
    this.resizes = [
      canvas.interaction.click.subscribe((event) => interaction.click.next(event)),
      canvas.interaction.drag.subscribe((event) => interaction.drag.next(event)),
      canvas.interaction.hover.subscribe((event) => interaction.hover.next(event)),
      canvas.input.resize.pipe(debounceTime(50)).subscribe(() => plugin.handleResize()),
    ];
    plugin.handleResize();
    plugin.animationLoop.start();
    void canvas.device.lost.then(({ reason }) => {
      if (reason !== 'destroyed') onLost();
    });
  }

  get size(): Size {
    const { width, height } = this.canvas.canvas;
    return { width, height };
  }

  readonly hasLamps = true;
  readonly glides = true;

  aside<T>(work: () => Promise<T>): Promise<T> {
    return this.canvas.scene.keepAside(work);
  }

  partsOf(representation: Representation.Any): readonly Part[] {
    return this.canvas.scene.of(representation);
  }

  setLamps(lamps: Lamps | null): void {
    this.canvas.setLamps(lamps);
  }

  setArt(art: Art): void {
    this.canvas.setArt(art);
  }

  setLens(lens: LensWanted | null): void {
    this.canvas.setLens(lens);
  }

  readonly hasMist = true;

  setMists(mists: readonly MistWanted[]): void {
    this.canvas.setMists(mists);
  }

  readonly hasFlow = true;

  setFlow(flow: FlowWanted | null): void {
    this.canvas.setFlow(flow);
  }

  setFlowSpeed(speed: number): void {
    this.canvas.setFlowSpeed(speed);
  }

  stepFlow(seconds: number, whole: number): void {
    this.canvas.stepFlow(seconds, whole);
  }

  private aim({ width, height }: Size) {
    const { pictureCamera: own, canvas } = this;
    Camera.copySnapshot(own.state, canvas.camera.state);
    Object.assign(own.viewport, { x: 0, y: 0, width, height });
    own.update();
    canvas.commit();
    canvas.syncNow();
    const { clientWidth, clientHeight } = canvas.canvas;
    const density = Math.min(width / clientWidth, height / clientHeight);
    return { scene: canvas.sceneFrom(own), size: { width, height, density } };
  }

  async picture(wanted: Size, { transparent }: { transparent: boolean }): Promise<Blob> {
    const { scene, size } = this.aim(wanted);
    const { occlusion } = scene.style;
    // On screen, dark hollows on what is very clear are left out to save time. Not here.
    const style = { ...scene.style, occlusion: occlusion && { ...occlusion, clearest: 1 } };
    const all = { ...scene, style };
    const pixels = await this.canvas.renderer.picture(all, { ...size, transparent });
    const sheet = new OffscreenCanvas(size.width, size.height);
    sheet.getContext('2d')!.putImageData(new ImageData(pixels, size.width, size.height), 0, 0);
    return sheet.convertToBlob({ type: 'image/png' });
  }

  async film(
    wanted: Size,
    shoot: (frame: () => Promise<Uint8ClampedArray<ArrayBuffer>>) => Promise<void>,
  ): Promise<void> {
    await shoot(() => {
      const { scene, size } = this.aim(wanted);
      const options = { ...size, transparent: false, pictures: FILM_PICTURES };
      return this.canvas.renderer.picture(scene, options);
    });
  }

  lookAgain(page: NonNullable<Canvas3D.ClickEvent['page']>): Promise<Loci> {
    return this.canvas.lookAgain(page);
  }

  dispose(): void {
    this.resizes.forEach((one) => one.unsubscribe());
    this.parent.remove();
  }
}
