import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import type { Scene } from 'molstar/lib/mol-gl/scene';
import { Sphere3D } from 'molstar/lib/mol-math/geometry';
import { Quat, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Axis, CameraView, Clipping } from '../../types';

/** Where the camera is and what it turns around. `radius` is how much around that is in view. */
export interface Pose {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly radius: number;
}

interface Sphere {
  readonly center: Vec3;
  readonly radius: number;
}

interface Lens {
  readonly mode: 'perspective' | 'orthographic';
  /** Vertical, in radians. */
  readonly fov: number;
}

/** `back` points at the viewer. */
interface Side {
  readonly back: Vec3;
  readonly up: Vec3;
}

export type Planes = Pick<Clipping, 'near' | 'far'>;

/** The planes never touch, so there is always something to see. */
const THINNEST = 1;
/** Where fog begins, as a fraction of the way from the near plane to the far one. */
const FOG_START = 0.7;
const DEFAULT_FOG = 30;

/**
 * Moves Mol*'s camera. Every move starts from where the last one will end, so that moves can
 * follow each other without waiting for the animation. Mol* clips evenly on both sides of the
 * target; here the two planes are independent.
 */
export class CameraRig {
  private readonly camera: Camera;
  /**
   * Mol* measures the scene only when asked through this. The spheres that the canvas itself
   * gives are from before the last change.
   */
  private scene: Pick<Scene, 'boundingSphere' | 'boundingSphereVisible'> | null = null;
  /** Around what was visible last, even if nothing is now. */
  private readonly seen = Sphere3D();
  /** Null to cut nothing away, however large the scene gets. */
  private planes: Planes | null = null;
  private lens: Lens;
  private readonly stop: () => void;

  constructor(
    private readonly canvas: Canvas3D,
    private readonly onChange: () => void,
  ) {
    this.camera = canvas.camera;
    this.lens = { mode: this.camera.state.mode, fov: this.camera.state.fov };
    this.overridePlanes(this.camera);
    // The first call comes at once, before anything has changed.
    let ready = false;
    const changes = this.camera.stateChanged.subscribe((to) => {
      // Only the size of the scene has changed.
      if (!ready || !to.target) return;
      this.onChange();
    });
    ready = true;
    // With automatic moves off, Mol* no longer notes how large the scene is either.
    const commits = canvas.reprCount.subscribe(() => {
      const { radius } = (this.scene ?? canvas).boundingSphere;
      if (radius > 0) this.camera.setState({ radiusMax: radius }, 0);
    });
    this.stop = () => {
      changes.unsubscribe();
      commits.unsubscribe();
    };
  }

  dispose(): void {
    this.stop();
  }

  /** Where the camera is, or will be once it stops moving. */
  pose(): Pose {
    const { transition, state } = this.camera;
    const { position, target, up, radius } = transition.inTransition ? transition.target : state;
    return {
      position: Vec3.clone(position),
      target: Vec3.clone(target),
      up: Vec3.clone(up),
      radius,
    };
  }

  private moveTo(pose: Pose, durationMs: number): void {
    const snapshot = { ...pose, ...this.lens };
    // Mol* cuts the radius down to the size of the scene, which it may not know yet.
    const radiusMax = Math.max(this.camera.state.radiusMax, pose.radius);
    // On its way somewhere, Mol* would only change where to, and still take its time.
    if (durationMs <= 0) this.camera.transition.inTransition = false;
    this.camera.setState({ ...snapshot, radiusMax }, durationMs);
    // This one also adapts how far one can zoom, but Mol* drops it while nothing is visible,
    // as after `hide everything`, so it can't be the only one.
    this.canvas.requestCameraReset({
      snapshot: (scene) => {
        this.scene = scene;
        return snapshot;
      },
      durationMs,
    });
  }

  /** Around everything that is visible. */
  visibleSphere(): Sphere {
    const now = (this.scene ?? this.canvas).boundingSphereVisible;
    return now.radius > 0 ? Sphere3D.copy(this.seen, now) : this.seen;
  }

  /** What is cut away, or null for nothing. */
  cut(): Planes | null {
    return this.planes;
  }

  setView({ position, target, up, radius, clipping }: CameraView, durationMs: number): void {
    const vector = (v: CameraView['up']) => Vec3.create(...v);
    const pose = { position: vector(position), target: vector(target), up: vector(up), radius };
    this.planes = clipping;
    this.moveTo(pose, durationMs);
  }

  /** Fit a sphere to the view, and cut away what is in front of it and behind it. */
  zoom(sphere: Sphere, durationMs: number, side?: Side): void {
    this.planes = { near: sphere.radius, far: sphere.radius };
    this.fit(sphere, durationMs, side);
  }

  /** Fit a sphere around everything to the view. */
  showAll(sphere: Sphere, durationMs: number, side?: Side): void {
    this.planes = null;
    this.fit(sphere, durationMs, side);
  }

  /** The scene is seen from the same side as now unless told otherwise. */
  private fit({ center, radius }: Sphere, durationMs: number, side?: Side): void {
    const now = this.pose();
    const { mode, fov } = this.lens;
    const { width, height } = this.camera.viewport;
    const back = side?.back ?? Vec3.sub(Vec3(), now.position, now.target);
    const distance = Camera.targetDistance(radius, mode, fov, width, height);
    const position = Vec3.add(Vec3(), center, Vec3.setMagnitude(Vec3(), back, distance));
    this.moveTo({ position, target: center, up: side?.up ?? now.up, radius }, durationMs);
  }

  /** Put `center` in the middle, without zooming or turning. */
  center(center: Vec3, durationMs: number): void {
    const now = this.pose();
    const by = Vec3.sub(Vec3(), center, now.target);
    const position = Vec3.add(Vec3(), now.position, by);
    this.moveTo({ ...now, position, target: center }, durationMs);
  }

  /** Turn the scene, by the right-hand rule, which means the camera goes the other way. */
  turn(axis: Axis, degrees: number, durationMs: number): void {
    const now = this.pose();
    const around = this.axes(now)[axis];
    const turn = Quat.setAxisAngle(Quat(), around, (-degrees * Math.PI) / 180);
    const back = Vec3.sub(Vec3(), now.position, now.target);
    const position = Vec3.add(Vec3(), now.target, Vec3.transformQuat(back, back, turn));
    const up = Vec3.transformQuat(Vec3(), now.up, turn);
    this.moveTo({ ...now, position, up }, durationMs);
  }

  move(axis: Axis, distance: number, durationMs: number): void {
    const now = this.pose();
    const by = Vec3.scale(Vec3(), this.axes(now)[axis], -distance);
    const position = Vec3.add(Vec3(), now.position, by);
    // Towards the viewer, the scene gets closer but still turns around the same point.
    const target = axis === 'z' ? now.target : Vec3.add(Vec3(), now.target, by);
    const passed = Vec3.dot(Vec3.sub(Vec3(), position, target), this.axes(now).z) <= 0;
    if (!passed) this.moveTo({ ...now, position, target }, durationMs);
  }

  magnify(factor: number, durationMs: number): void {
    const now = this.pose();
    const back = Vec3.sub(Vec3(), now.position, now.target);
    const position = Vec3.scaleAndAdd(Vec3(), now.target, back, 1 / factor);
    this.moveTo({ ...now, position }, durationMs);
  }

  /** Change the lens, moving the camera so that what it turns around stays the same size. */
  setLens(mode: Lens['mode'], degrees: number): void {
    const fov = (degrees * Math.PI) / 180;
    const factor = Math.tan(fov / 2) / Math.tan(this.lens.fov / 2);
    this.lens = { mode, fov };
    // Without anything to look at, Mol* would keep the move for whatever comes first.
    if (this.visibleSphere().radius > 0) this.magnify(factor, 0);
    else this.camera.setState(this.lens);
  }

  setFog(on: boolean): void {
    this.canvas.setProps({
      cameraFog: on
        ? { name: 'on', params: { intensity: DEFAULT_FOG } }
        : { name: 'off', params: {} },
    });
  }

  clipping(): Clipping {
    const scene = this.visibleSphere();
    const depth = scene.radius + Vec3.distance(scene.center, this.pose().target);
    return { ...(this.planes ?? { near: depth, far: depth }), depth };
  }

  setClipping(change: { near?: number; far?: number }): void {
    const { near, far } = { ...this.clipping(), ...change };
    // The plane that moves gives way to the other.
    if (change.near !== undefined && change.far === undefined) {
      this.planes = { near: Math.max(near, THINNEST - far), far };
    } else {
      this.planes = { near, far: Math.max(far, THINNEST - near) };
    }
    this.canvas.requestDraw();
    this.onChange();
  }

  /** Enough on both sides of where the camera is now, even while it moves. */
  private wholeDepth(): Planes {
    const scene = this.visibleSphere();
    const depth = scene.radius + Vec3.distance(scene.center, this.camera.state.target);
    return { near: depth, far: depth };
  }

  /** How far each point lies towards the viewer from what the camera turns around. */
  depthsOf(points: ArrayLike<number>): { nearest: number; farthest: number } {
    const now = this.pose();
    const [x0, y0, z0] = now.target;
    const [zx, zy, zz] = this.axes(now).z;
    let nearest = -Infinity;
    let farthest = Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const depth =
        (points[i]! - x0!) * zx! + (points[i + 1]! - y0!) * zy! + (points[i + 2]! - z0!) * zz!;
      nearest = Math.max(nearest, depth);
      farthest = Math.min(farthest, depth);
    }
    return { nearest, farthest };
  }

  /** The directions of the screen: x to the right, y up and z towards the viewer. */
  private axes({ position, target, up }: Pose): Record<Axis, Vec3> {
    const z = Vec3.normalize(Vec3(), Vec3.sub(Vec3(), position, target));
    const x = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), up, z));
    return { x, y: Vec3.cross(Vec3(), z, x), z };
  }

  /**
   * Mol* works these four out anew for each frame and then reads them back, so answering with
   * other numbers is enough to move the planes.
   */
  overridePlanes(camera: Camera): void {
    const own = {
      near: camera.near,
      far: camera.far,
      fogNear: camera.fogNear,
      fogFar: camera.fogFar,
    };
    const placed = {
      near: ({ near }: Planes) => {
        const { position, target, minNear, radiusMax } = camera.state;
        return Math.max(Vec3.distance(position, target) - near, Math.min(radiusMax, minNear));
      },
      far: ({ far }: Planes) =>
        Math.max(
          Vec3.distance(camera.state.position, camera.state.target) + far,
          camera.near + 0.01,
        ),
      fogNear: () => {
        const start = camera.state.fog > 0 ? FOG_START : 1;
        return camera.near + start * (camera.far - camera.near);
      },
      fogFar: () => camera.far,
    };
    for (const key of Object.keys(own) as (keyof typeof own)[]) {
      Object.defineProperty(camera, key, {
        get: () => {
          // Mol* works with the camera before there is a scene.
          const empty = this.visibleSphere().radius <= 0;
          return empty ? own[key] : placed[key](this.planes ?? this.wholeDepth());
        },
        set: (value: number) => {
          own[key] = value;
        },
      });
    }
  }
}
