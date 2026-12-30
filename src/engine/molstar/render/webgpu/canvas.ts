import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { type Canvas3D, DefaultCanvas3DParams } from 'molstar/lib/mol-canvas3d/canvas3d';
import { TrackballControls } from 'molstar/lib/mol-canvas3d/controls/trackball';
import { Canvas3dInteractionHelper } from 'molstar/lib/mol-canvas3d/helper/interaction-events';
import type { AsyncPickData, PickData } from 'molstar/lib/mol-canvas3d/passes/pick';
import type { Scene as MolstarScene } from 'molstar/lib/mol-gl/scene';
import { Sphere3D } from 'molstar/lib/mol-math/geometry';
import { Vec2, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { EmptyLoci, isEmptyLoci, type Loci } from 'molstar/lib/mol-model/loci';
import { Representation } from 'molstar/lib/mol-repr/representation';
import { Color } from 'molstar/lib/mol-util/color';
import { InputObserver } from 'molstar/lib/mol-util/input/input-observer';
import { deepClone } from 'molstar/lib/mol-util/object';
import { BehaviorSubject } from 'rxjs';
import { isLight } from '../../../color';
import type { Art, Eye, Lamps, Style } from '../../../gpu/drawable';
import type { Lens } from '../../../gpu/lens';
import { invert, multiply, projectionFor } from '../../../gpu/matrix';
import { Pace } from '../../../gpu/pace';
import type { Renderer, Scene, Sign, Whereabouts } from '../../../gpu/renderer';
import type { FlowWanted, LensWanted, MistWanted, StageCanvas } from '../stage';
import { axesFor } from './axes';
import type { MolstarDrawable } from './drawables';
import { GpuScene } from './scene';

type Props = { -readonly [K in keyof Canvas3D['props']]: Canvas3D['props'][K] };
type Change = Parameters<Canvas3D['setProps']>[0];
type Mark = Parameters<Canvas3D['mark']>;
type ResetOptions = NonNullable<Parameters<Canvas3D['requestCameraReset']>[0]>;

/** How far from something small the pointer can be and still mean it, in pixels of the page. */
const PADDING = 3;

/** How much is left of the usual light when there are lamps. */
const DIMMED = { usual: 0.28, gentle: 0.5, onPaper: 0.8 } as const;

/** How wide the opening of a lens usually is, for each ångström to what is sharp. */
const OPENING = 0.028;

/** Views that show less than this around their middle are close-ups, in ångströms. */
const CLOSE = 14;
const FORWARD = 0.8;
/** How much a gentle lens blurs a whole molecule. */
const GENTLY = 0.6;

/** How many times a second a spark gets to where the next one was. */
const SPARKING = 0.3;

/** How far apart things have to be for a line between them, in looks that are drawn with lines. */
const DRAWN = 14;

/** A reading of what is where, and the camera it was taken with. */
interface Reading {
  readonly found: Whereabouts;
  /** From the picture back to the scene. */
  readonly back: ArrayLike<number>;
}

/**
 * Stands in for Mol*'s canvas. Mol*'s camera, controls and mouse handling are the same as ever, and
 * so are the shapes that it makes of molecules; only the drawing is ours.
 */
export class GpuCanvas implements StageCanvas {
  /** Mol* only asks whether it can leave spheres and cylinders to the graphics card. */
  readonly webgl = { extensions: { fragDepth: true, textureFloat: true } };
  readonly scene = new GpuScene();
  readonly input: InputObserver;
  readonly camera: Camera;
  readonly reprCount = new BehaviorSubject(0);
  readonly interaction: Canvas3dInteractionHelper['events'];

  private readonly settings: Props = deepClone(DefaultCanvas3DParams) as unknown as Props;
  private readonly controls: TrackballControls;
  private readonly pointing: Canvas3dInteractionHelper;
  private lamps: Lamps | null = null;
  private art: Art = 'none';
  private lens: LensWanted | null = null;
  private readonly pace = new Pace();
  private mists: readonly MistWanted[] = [];
  private flow: FlowWanted | null = null;
  /** How far the sparks are, from 0 to 1, how fast they go, and when they last moved. */
  private round = 0;
  private flowSpeed = 1;
  private flowed = 0;
  private sign: Sign | null = null;
  private marks: Mark[] = [];
  private reset: ResetOptions | null = null;
  private paused = false;
  private resized = true;
  private time = 0;
  /** What has changed since the last picture. */
  private pending = { scene: true, marks: false };
  /** Good until something moves. */
  private reading: Reading | null = null;
  private asking: Promise<Reading | null> | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly renderer: Renderer,
    props: Change,
  ) {
    this.input = InputObserver.fromElement(canvas, { pixelScale: 1, preventGestures: true });
    const { camera, cameraFog, cameraClipping } = this.settings;
    const viewport = { x: 0, y: 0, width: canvas.width || 128, height: canvas.height || 128 };
    this.camera = new Camera(
      {
        position: Vec3.create(0, 0, 100),
        mode: camera.mode,
        fog: cameraFog.name === 'on' ? cameraFog.params.intensity : 0,
        clipFar: cameraClipping.far,
        minNear: cameraClipping.minNear,
        fov: (camera.fov * Math.PI) / 180,
      },
      viewport,
    );
    const { trackball, interaction } = this.settings;
    const scene = this.scene as unknown as MolstarScene;
    this.controls = TrackballControls.create(this.input, this.camera, scene, trackball as never);
    this.pointing = new Canvas3dInteractionHelper(
      (target) => this.identify(target as Vec2),
      (target) => this.asyncIdentify(target as Vec2),
      (id) => this.getLoci(id),
      this.input,
      this.camera,
      this.controls,
      interaction,
    );
    this.interaction = this.pointing.events;
    this.setProps(props);
  }

  // ── What is drawn ────────────────────────────────────────────────────────

  add(representation: Representation.Any): void {
    this.scene.add(representation);
  }

  remove(representation: Representation.Any): void {
    this.scene.remove(representation);
  }

  update(representation?: Representation.Any): void {
    if (representation) this.scene.add(representation);
    else this.scene.touch();
  }

  syncVisibility(): void {
    this.scene.touch();
  }

  clear(): void {
    this.scene.clear();
  }

  get boundingSphere() {
    return this.scene.boundingSphere;
  }
  get boundingSphereVisible() {
    return this.scene.boundingSphereVisible;
  }

  // ── Settings ─────────────────────────────────────────────────────────────

  get props(): Props {
    return this.settings;
  }

  setProps(change: Change): void {
    const props = typeof change === 'function' ? {} : change;
    if (typeof change === 'function') change(this.settings as never);
    const { settings } = this;
    const { camera, cameraFog, renderer, marking, postprocessing, trackball } = props;
    if (camera?.manualReset !== undefined) settings.camera.manualReset = camera.manualReset;
    if (camera?.helper?.axes) {
      settings.camera.helper = { ...settings.camera.helper, ...camera.helper } as never;
      const { axes } = settings.camera.helper;
      this.sign = axes.name === 'on' ? axesFor(axes.params, this.camera) : null;
    }
    if (cameraFog) {
      settings.cameraFog = cameraFog as Props['cameraFog'];
      const fog = settings.cameraFog.name === 'on' ? settings.cameraFog.params.intensity : 0;
      if (fog !== this.camera.state.fog) this.camera.setState({ fog }, 0);
    }
    if (renderer) settings.renderer = { ...settings.renderer, ...renderer } as never;
    if (marking) settings.marking = { ...settings.marking, ...marking };
    if (postprocessing) {
      settings.postprocessing = { ...settings.postprocessing, ...postprocessing } as never;
    }
    if (trackball) {
      this.controls.setProps(trackball as never);
      settings.trackball = { ...settings.trackball, ...this.controls.props } as never;
    }
    this.requestDraw();
  }

  setAttribs({ trackball }: Parameters<Canvas3D['setAttribs']>[0]): void {
    if (trackball) this.controls.setAttribs(trackball);
  }

  setLamps(lamps: Lamps | null): void {
    this.lamps = lamps;
    this.requestDraw();
  }

  setArt(art: Art): void {
    this.art = art;
    this.requestDraw();
  }

  setLens(lens: LensWanted | null): void {
    this.lens = lens;
    this.requestDraw();
  }

  setMists(mists: readonly MistWanted[]): void {
    this.mists = mists;
    this.reachOut();
  }

  setFlow(flow: FlowWanted | null): void {
    this.flow = flow;
    this.reachOut();
  }

  setFlowSpeed(speed: number): void {
    this.flowSpeed = speed;
  }

  stepFlow(seconds: number, whole: number): void {
    // A whole number of sparks goes by, so that the film can go round.
    const times =
      this.flowSpeed === 0 ? 0 : Math.max(1, Math.round(whole * SPARKING * this.flowSpeed));
    this.round = (this.round + (times * seconds) / whole) % 1;
  }

  /** Make room for what isn't made of Mol*'s objects. */
  private reachOut(): void {
    this.scene.setBeyond(
      [...this.mists, ...(this.flow ? [this.flow] : [])].map(({ sphere: [x, y, z, radius] }) =>
        Sphere3D.create(Vec3.create(x, y, z), radius),
      ),
    );
    this.requestDraw();
  }

  /** The light and the colours, as our renderer wants them. */
  get style(): Style {
    const { renderer, marking, postprocessing } = this.settings;
    const { occlusion, shadow, outline } = postprocessing;
    const [light] = renderer.light;
    const way = Vec3.directionFromSpherical(
      Vec3(),
      ((light?.inclination ?? 0) * Math.PI) / 180,
      ((light?.azimuth ?? 0) * Math.PI) / 180,
      -1,
    );
    const tinted = renderer.colorMarker;
    const edged = marking.enabled;
    // In full light, a lamp would hardly be seen.
    const { lamps, art } = this;
    // On paper, what is dark stands out and what shines doesn't.
    const paper = isLight(renderer.backgroundColor);
    const dimmed = lamps ? DIMMED[!lamps.gentle ? 'usual' : paper ? 'onPaper' : 'gentle'] : 1;
    return {
      background: rgb(renderer.backgroundColor),
      ambient: renderer.ambientIntensity * dimmed,
      direct: (light?.intensity ?? 0) * dimmed,
      light: [way[0]!, way[1]!, way[2]!],
      fog: this.camera.state.fog > 0,
      celSteps: renderer.celSteps,
      occlusion:
        occlusion.name === 'on'
          ? {
              radius: 2 ** occlusion.params.radius,
              strength: occlusion.params.bias,
              clearest: occlusion.params.transparentThreshold,
            }
          : null,
      art,
      lamps,
      mists: this.mists,
      flow: this.flow && { lines: this.flow, round: this.round, moving: this.flowSpeed > 0 },
      shadows:
        shadow.name === 'on'
          ? { steps: shadow.params.steps, distance: shadow.params.maxDistance }
          : null,
      outline:
        outline.name === 'on'
          ? { color: rgb(outline.params.color), threshold: 50 * outline.params.threshold }
          : art === 'neon' || art === 'painting'
            ? { color: [0, 0, 0], threshold: DRAWN }
            : null,
      marks:
        tinted || edged
          ? {
              pointed: {
                tint: rgb(renderer.highlightColor),
                edge: rgb(marking.highlightEdgeColor),
                strength: tinted ? renderer.highlightStrength : 0,
              },
              selected: {
                tint: rgb(renderer.selectColor),
                edge: rgb(marking.selectEdgeColor),
                strength: tinted ? renderer.selectStrength : 0,
              },
              hidden: marking.ghostEdgeStrength,
            }
          : null,
    };
  }

  sceneFrom(camera: Camera): Scene {
    const eye = { ...eyeOf(camera), lens: this.lens && this.lensFor(this.lens, camera) };
    return { eye, style: this.style, sign: this.sign };
  }

  /** The opening grows with the distance, so that a close-up is blurred as much as an overview. */
  private lensFor({ focus, blur, gentle }: LensWanted, camera: Camera): Lens {
    const { view, state } = camera;
    const awayOf = (place: ArrayLike<number>) =>
      -Vec3.transformMat4(Vec3(), place as unknown as Vec3, view)[2]!;
    let distance = awayOf(focus ?? state.target);
    let opening = blur * OPENING;
    if (!focus) {
      // Close to something, its middle is what counts. Of a whole molecule, that is its front.
      const across = distance * Math.tan(state.fov / 2);
      const reach = Math.min(across, this.scene.boundingSphereVisible.radius);
      const beyond = Math.max(0, reach - CLOSE);
      if (gentle) {
        const whole = Math.min(1, beyond / CLOSE);
        const lamps = (this.lamps?.places ?? []).map(awayOf).filter((away) => away > camera.near);
        const front = lamps.length > 0 ? Math.min(...lamps) : distance - FORWARD * beyond;
        distance += whole * (front - distance);
        opening *= 1 + whole * (GENTLY - 1);
      } else distance -= FORWARD * beyond;
    }
    distance = Math.max(distance, camera.near, 1);
    return { distance, radius: opening * distance };
  }

  // ── Frames ───────────────────────────────────────────────────────────────

  get device(): GPUDevice {
    return this.renderer.device;
  }

  get density(): number {
    return this.canvas.width / Math.max(1, this.canvas.clientWidth);
  }

  requestDraw(): void {
    this.pending.scene = true;
  }

  requestResize(): void {
    this.resized = true;
  }

  requestCameraReset(options: ResetOptions = {}): void {
    this.reset = { ...this.reset, ...options };
  }

  requestAnimationFrame(callback: FrameRequestCallback): number {
    return requestAnimationFrame(callback);
  }

  cancelAnimationFrame(handle: number): void {
    cancelAnimationFrame(handle);
  }

  tick(time: number): void {
    this.time = time;
    this.commit();
    this.camera.transition.tick(time);
    this.draw();
    if (!this.camera.transition.inTransition) this.pointing.tick(time);
  }

  resetTime(time: number): void {
    this.time = time;
    this.controls.start(time);
    this.pointing.resetTime(time);
  }

  /** Take in what has been added or removed. */
  commit(): void {
    if (this.scene.settle()) {
      this.pending.scene = true;
      this.reprCount.next(this.scene.count);
    }
    this.moveCamera();
  }

  private moveCamera(): void {
    const { reset, scene, camera, controls } = this;
    if (!reset) return;
    this.reset = null;
    const { center, radius } = scene.boundingSphereVisible;
    if (radius <= 0) return;
    const { autoAdjustMinMaxDistance: adjust } = controls.props;
    if (adjust.name === 'on') {
      const { minDistanceFactor, minDistancePadding, maxDistanceFactor, maxDistanceMin } =
        adjust.params;
      controls.setProps({
        minDistance: minDistanceFactor * radius + minDistancePadding,
        maxDistance: Math.max(maxDistanceFactor * radius, maxDistanceMin),
      });
    }
    const focus = camera.getFocus(center, radius);
    const { snapshot, durationMs = this.settings.cameraResetDurationMs } = reset;
    const wanted =
      typeof snapshot === 'function'
        ? snapshot(scene as unknown as MolstarScene, camera)
        : snapshot;
    const radiusMax = scene.boundingSphere.radius * this.settings.sceneRadiusFactor;
    camera.setState({ ...focus, ...wanted, radiusMax }, durationMs);
  }

  private draw(): void {
    if (this.paused) return;
    if (this.resized) this.resize();
    if (this.applyMarks()) this.pending.marks = true;
    this.controls.update(this.time);
    if (this.camera.update()) this.pending.scene = true;
    // What has changed waits for the next picture.
    if (this.renderer.busy) return;
    // After a while in another tab, sparks go on from where they were.
    const passed = Math.min(0.1, Math.max(0, (this.time - this.flowed) / 1000));
    this.flowed = this.time;
    if (this.flow) this.round = (this.round + passed * SPARKING * this.flowSpeed) % 1;
    const { pending } = this;
    if (pending.scene) this.pace.drew(this.time);
    else this.pace.rest();
    const scene = { ...this.sceneFrom(this.camera), quick: this.pace.slow };
    if (pending.scene || pending.marks) {
      const change = this.renderer.sync(this.scene.drawables(), this.sign?.drawables ?? []);
      this.pending = { scene: false, marks: false };
      change.scene ||= pending.scene;
      change.marks ||= pending.marks;
      if (change.scene) this.reading = null;
      this.renderer.draw(scene, change, this.density);
    } else {
      this.renderer.draw(scene, pending, this.density);
    }
  }

  /** Bring the graphics card up to date without drawing on the page, for pictures. */
  syncNow(): void {
    this.applyMarks();
    const change = this.renderer.sync(this.scene.drawables(), this.sign?.drawables ?? []);
    this.pending.scene ||= change.scene;
    this.pending.marks ||= change.marks;
  }

  private resize(): void {
    this.resized = false;
    const { width, height } = this.canvas;
    Object.assign(this.camera.viewport, { x: 0, y: 0, width, height });
    Object.assign(this.controls.viewport, { x: 0, y: 0, width, height });
    this.pending.scene = true;
  }

  /** Stop drawing, as while pictures are made of something that the page shouldn't show. */
  pause(noDraw = false): void {
    this.paused = noDraw;
  }

  animate(): void {
    this.paused = false;
    this.resetTime(this.time);
    this.pending.scene = true;
  }

  resume(): void {
    this.paused = false;
  }

  // ── The pointer ──────────────────────────────────────────────────────────

  mark(...mark: Mark): void {
    this.marks.push(mark);
  }

  private applyMarks(): boolean {
    let changed = false;
    for (const [{ repr, loci }, action] of this.marks) {
      for (const one of repr ? [repr] : this.scene.representations) {
        changed = one.mark(loci, action) || changed;
      }
    }
    this.marks = [];
    return changed;
  }

  getLoci(id: PickData['id'] | undefined): Representation.Loci {
    if (id) {
      for (const repr of this.scene.representations) {
        const loci = repr.getLoci(id);
        if (!isEmptyLoci(loci)) return { loci, repr };
      }
    }
    return { loci: EmptyLoci, repr: Representation.Empty };
  }

  /** What is there, if that is known already. Finding out takes a moment. */
  identify(page: ArrayLike<number>): PickData | undefined {
    return this.reading ? pickIn(this.reading, page) : undefined;
  }

  asyncIdentify(page: ArrayLike<number>): AsyncPickData {
    const { reading } = this;
    if (reading) return { tryGet: () => pickIn(reading, page) };
    let answer: PickData | undefined | 'pending' = 'pending';
    this.read().then(
      (found) => (answer = found ? pickIn(found, page) : undefined),
      () => (answer = undefined),
    );
    return { tryGet: () => answer };
  }

  async lookAgain(page: ArrayLike<number>): Promise<Loci> {
    const reading = this.reading ?? (await this.read());
    return this.getLoci(reading ? pickIn(reading, page)?.id : undefined).loci;
  }

  private read(): Promise<Reading | null> {
    this.asking ??= this.readNow().finally(() => (this.asking = null));
    return this.asking;
  }

  private async readNow(): Promise<Reading | null> {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === 0 || height === 0) return null;
    const scene = this.sceneFrom(this.camera);
    const part = { x: 0, y: 0, width, height, of: { width, height } };
    const { view, projection } = scene.eye;
    const back = invert(multiply(projectionFor(projection, part), view));
    // Anything that is drawn from now on makes this reading a thing of the past.
    const latest = {};
    this.latest = latest;
    this.reading = null;
    const found = await this.renderer.map(scene, width, height);
    const reading = { found, back };
    if (this.latest === latest && !this.moved(view, projection)) this.reading = reading;
    return reading;
  }
  private latest: object | null = null;

  private moved(view: ArrayLike<number>, projection: ArrayLike<number>): boolean {
    const now = eyeOf(this.camera);
    const differs = (a: ArrayLike<number>, b: ArrayLike<number>) =>
      Array.from(a).some((value, i) => value !== b[i]);
    return this.pending.scene || differs(now.view, view) || differs(now.projection, projection);
  }

  dispose(): void {
    this.scene.clear();
    this.controls.dispose();
    this.pointing.dispose();
    this.input.dispose();
    this.reprCount.complete();
    this.renderer.dispose();
  }
}

/** What the camera sees now. The arrays are copies, because Mol* goes on using its own. */
export function eyeOf(camera: Camera): Eye {
  const { near, far, fogNear, fogFar } = camera;
  return {
    view: Float64Array.from(camera.view),
    projection: Float64Array.from(camera.projection),
    orthographic: camera.state.mode === 'orthographic',
    ...{ near, far, fogNear, fogFar },
  };
}

/** The nearest thing within a few pixels of a place on the page. */
function pickIn({ found, back }: Reading, page: ArrayLike<number>): PickData | undefined {
  const [x0, y0] = [Math.floor(page[0]!), Math.floor(page[1]!)];
  for (const [dx, dy] of AROUND) {
    const [x, y] = [x0 + dx, y0 + dy];
    const hit = found.at(x, y);
    if (!hit) continue;
    const ndc = [((x + 0.5) / found.width) * 2 - 1, 1 - ((y + 0.5) / found.height) * 2];
    const at = [0, 1, 2, 3].map(
      (row) =>
        back[row]! * ndc[0]! +
        back[4 + row]! * ndc[1]! +
        back[8 + row]! * hit.depth +
        back[12 + row]!,
    );
    const position = Vec3.create(at[0]! / at[3]!, at[1]! / at[3]!, at[2]! / at[3]!);
    const objectId = (hit.of as MolstarDrawable).id;
    return { id: { objectId, instanceId: hit.instance, groupId: hit.group }, position };
  }
  return undefined;
}

/** The pixels around one, from the nearest to the farthest. */
const AROUND = Array.from({ length: (2 * PADDING + 1) ** 2 }, (_, i) => {
  const wide = 2 * PADDING + 1;
  return [(i % wide) - PADDING, Math.floor(i / wide) - PADDING] as const;
})
  .filter(([x, y]) => Math.hypot(x, y) <= PADDING)
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

const rgb = (color: Color): [number, number, number] => {
  const [r, g, b] = Color.toRgbNormalized(color);
  return [r, g, b];
};
