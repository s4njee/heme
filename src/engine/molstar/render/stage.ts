import type { Camera } from 'molstar/lib/mol-canvas3d/camera';
import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import type { Loci } from 'molstar/lib/mol-model/loci';
import type { PluginContext } from 'molstar/lib/mol-plugin/context';
import { Task } from 'molstar/lib/mol-task';
import type { Representation } from 'molstar/lib/mol-repr/representation';
import type { Art, Column, Kind, Lamps } from '../../gpu/drawable';
import type { Fading, Gliding } from '../../gpu/glide';
import type { Flow } from '../../gpu/flow';
import type { Mist } from '../../gpu/mist';
import { EngineError } from '../../types';
import { lookAgain } from './pointer';

/** What Heme uses of Mol*'s canvas. Anything that can do this can draw for the engine. */
export type StageCanvas = Pick<
  Canvas3D,
  | 'boundingSphere'
  | 'boundingSphereVisible'
  | 'camera'
  | 'input'
  | 'reprCount'
  | 'commit'
  | 'mark'
  | 'pause'
  | 'animate'
  | 'requestCameraReset'
  | 'requestDraw'
  | 'setAttribs'
  | 'setProps'
> & {
  readonly props: Pick<Canvas3D['props'], 'camera' | 'marking' | 'postprocessing' | 'renderer'>;
};

/** A lens blurs what isn't as far away as its focus. */
export interface LensWanted {
  /** What is sharp. Without one, that is what the camera turns around. */
  readonly focus: readonly [x: number, y: number, z: number] | null;
  /** 1 is the usual. */
  readonly blur: number;
  /** Of a whole molecule, look at the nearest lamp instead of the front, and blur less. */
  readonly gentle: boolean;
}

/** A cloud, and what holds it. */
export interface MistWanted extends Mist {
  readonly sphere: readonly [x: number, y: number, z: number, radius: number];
}

/** Lines that shine, and what holds them. */
export interface FlowWanted extends Flow {
  readonly sphere: readonly [x: number, y: number, z: number, radius: number];
}

/** Something that is drawn, whose shape can be between two others. */
export interface Part {
  readonly kind: Kind;
  readonly shape: Gliding;
  readonly fade: Fading;
  /** A matrix for each copy of it, by columns. */
  readonly places: Column<Float32Array>;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Where the scene is drawn: on the page, and in pictures and films of it. */
export interface Stage {
  readonly canvas: StageCanvas;
  /** Of the canvas, in pixels of the screen. */
  readonly size: Size;
  /** Pictures are taken with a camera of their own. */
  readonly pictureCamera: Camera;
  /** Whether lamps light what is around them. Mol* only lets them shine. */
  readonly hasLamps: boolean;
  setLamps(lamps: Lamps | null): void;
  /** Whether shapes can glide from state to state. Mol* steps. */
  readonly glides: boolean;
  /** What Mol* makes and takes away again during `work` is never seen. */
  aside<T>(work: () => Promise<T>): Promise<T>;
  /** What a representation draws, for gliding. */
  partsOf(representation: Representation.Any): readonly Part[];
  /** Mol* has no looks of this kind. */
  setArt(art: Art): void;
  /** Everything is sharp with Mol*. */
  setLens(lens: LensWanted | null): void;
  /** Whether clouds can be seen. Mol* draws them on its own terms, or not at all. */
  readonly hasMist: boolean;
  setMists(mists: readonly MistWanted[]): void;
  /** Whether there can be lines that shine, with sparks on them. */
  readonly hasFlow: boolean;
  setFlow(flow: FlowWanted | null): void;
  /** How fast the sparks go. 1 is the usual, and at 0 they stand still. */
  setFlowSpeed(speed: number): void;
  /** Go on by some seconds, for films. If they last `whole`, the end leads back to the start. */
  stepFlow(seconds: number, whole: number): void;
  picture(size: Size, options: { transparent: boolean }): Promise<Blob>;
  /** Makes pictures one after another, of whatever the scene is by then. */
  film(
    size: Size,
    shoot: (frame: () => Promise<Uint8ClampedArray<ArrayBuffer>>) => Promise<void>,
  ): Promise<void>;
  /** What is really at a place on the page that seemed to be empty. */
  lookAgain(page: NonNullable<Canvas3D.ClickEvent['page']>): Loci | Promise<Loci>;
  dispose(): void;
}

/** Mol*'s own canvas, which draws with WebGL. */
export class MolstarStage implements Stage {
  constructor(private readonly plugin: PluginContext) {}

  get canvas(): Canvas3D {
    const canvas = this.plugin.canvas3d;
    if (!canvas) throw new EngineError('webgl-unavailable', 'The 3D view isn’t running.');
    return canvas;
  }

  readonly hasLamps = false;
  readonly glides = false;

  aside<T>(work: () => Promise<T>): Promise<T> {
    return work();
  }

  partsOf(): readonly Part[] {
    return [];
  }

  setLamps(): void {}

  setArt(): void {}

  setLens(): void {}

  readonly hasMist = false;

  setMists(): void {}

  readonly hasFlow = false;

  setFlow(): void {}

  setFlowSpeed(): void {}

  stepFlow(): void {}

  get size(): Size {
    const { drawingBufferWidth: width, drawingBufferHeight: height } = this.canvas.webgl.gl;
    return { width, height };
  }

  private get screenshots() {
    const helper = this.plugin.helpers.viewportScreenshot;
    if (!helper) throw new EngineError('webgl-unavailable', 'There is no 3D view to capture.');
    return helper;
  }

  get pictureCamera(): Camera {
    return (this.screenshots.imagePass as unknown as { _camera: Camera })._camera;
  }

  async picture(size: Size, { transparent }: { transparent: boolean }): Promise<Blob> {
    const { screenshots: helper } = this;
    const { resolution } = helper.values;
    helper.behaviors.values.next({
      ...helper.values,
      axes: this.canvas.props.camera.helper.axes,
      transparent,
      resolution: { name: 'custom', params: { ...size } },
    });
    try {
      const response = await fetch(await helper.getImageDataUri());
      return await response.blob();
    } finally {
      helper.behaviors.values.next({ ...helper.values, resolution, transparent: false });
    }
  }

  async film(
    { width, height }: Size,
    shoot: (frame: () => Promise<Uint8ClampedArray<ArrayBuffer>>) => Promise<void>,
  ): Promise<void> {
    const { screenshots: helper, canvas } = this;
    const { axes } = canvas.props.camera.helper;
    helper.behaviors.values.next({ ...helper.values, axes, transparent: false });
    const pass = helper.imagePass;
    const { multiSample, postprocessing } = pass.props;
    const { occlusion } = canvas.props.postprocessing;
    // What a single picture is given in detail would take minutes for a whole movie.
    pass.setProps({
      multiSample: { ...multiSample, sampleLevel: 2 },
      postprocessing: { ...postprocessing, occlusion },
    });
    try {
      await shoot(async () => {
        canvas.commit(true);
        const job = Task.create('Film', (runtime) => pass.getImageData(runtime, width, height));
        const { data } = await this.plugin.runTask(job);
        return data as Uint8ClampedArray<ArrayBuffer>;
      });
    } finally {
      pass.setProps({ multiSample });
    }
  }

  lookAgain(page: NonNullable<Canvas3D.ClickEvent['page']>): Loci {
    return lookAgain(this.canvas, page);
  }

  /** The plugin takes its own canvas away. */
  dispose(): void {}
}
