import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import { DefaultTrackballBindings } from 'molstar/lib/mol-canvas3d/controls/trackball';
import { Binding } from 'molstar/lib/mol-util/binding';
import { ButtonsType, ModifiersKeys } from 'molstar/lib/mol-util/input/input-observer';
import type { MouseMode } from '../../types';
import type { CameraRig } from './camera';

const { Primary, Secondary, Auxilary: Middle } = ButtonsType.Flag;

const on = (button: ButtonsType, held: Partial<ModifiersKeys> = {}) =>
  Binding.Trigger(button, ModifiersKeys.create(held));

/** Two fingers count as the secondary and middle buttons together, so either one matches. */
const PINCH = on(Secondary);
/** What browsers make of a pinch on a trackpad. */
const TRACKPAD_PINCH = on(Middle, { control: true });

type Action = 'rotate' | 'roll' | 'pan' | 'zoom' | 'wheelZoom' | 'planes' | 'wheelSlab';

const BINDINGS: Record<MouseMode, Record<Action, Binding>> = {
  simple: {
    rotate: Binding([on(Primary)]),
    roll: Binding([on(Primary, { alt: true })]),
    pan: Binding([on(Secondary), on(Primary, { shift: true }), on(Primary, { control: true })]),
    zoom: Binding([on(Middle)]),
    wheelZoom: Binding([on(Middle), TRACKPAD_PINCH]),
    planes: Binding.Empty,
    wheelSlab: Binding([on(Middle, { shift: true })]),
  },
  pymol: {
    rotate: Binding([on(Primary)]),
    roll: Binding([on(Primary, { alt: true })]),
    pan: Binding([on(Middle), on(Primary, { control: true })]),
    zoom: Binding([on(Secondary)]),
    wheelZoom: Binding([PINCH, TRACKPAD_PINCH]),
    planes: Binding([on(Secondary, { shift: true })]),
    wheelSlab: Binding([on(Middle), on(Middle, { shift: true })]),
  },
};

/** How much a drag from top to bottom magnifies, and how much of the depth it cuts through. */
const DRAG_ZOOM = 8;
const DRAG_DEPTH = 2;
const SLAB_STEP = 0.1;

/**
 * What the mouse, trackpad and fingers do. Mol*'s own controls turn, slide and zoom with the
 * wheel; the rest happens here. Its keyboard controls stay off, because Heme has its own.
 */
export class Controls {
  private mode: MouseMode = 'simple';
  private readonly stop: () => void;

  constructor(
    private readonly canvas: Canvas3D,
    private readonly rig: CameraRig,
  ) {
    const { input } = canvas;
    const subscriptions = [
      input.drag.subscribe(({ dx, dy, buttons, modifiers }) => {
        const { zoom, planes } = BINDINGS[this.mode];
        // As in PyMOL, pulling towards you brings the scene closer.
        if (Binding.match(zoom, buttons, modifiers)) rig.magnify(DRAG_ZOOM ** dy, 0);
        if (Binding.match(planes, buttons, modifiers)) {
          const { near, far, depth } = rig.clipping();
          const across = DRAG_DEPTH * depth;
          if (dy !== 0) rig.setClipping({ near: Math.min(near - dy * across, depth) });
          if (dx !== 0) rig.setClipping({ far: Math.min(far + dx * across, depth) });
        }
      }),
      input.wheel.subscribe(({ spinX, spinY, buttons, modifiers }) => {
        if (!Binding.match(BINDINGS[this.mode].wheelSlab, buttons, modifiers)) return;
        // Shift turns the wheel sideways on some systems.
        const spin = Math.abs(spinX) > Math.abs(spinY) ? spinX : spinY;
        this.resizeSlab(1 - Math.max(-1, Math.min(1, spin)) * SLAB_STEP);
      }),
      // Safari's trackpad pinch.
      input.gesture.subscribe(({ deltaScale }) => {
        if (deltaScale) rig.magnify(1 - deltaScale, 0);
      }),
    ];
    this.stop = () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }

  dispose(): void {
    this.stop();
  }

  setMode(mode: MouseMode): void {
    this.mode = mode;
    const { rotate, roll, pan, wheelZoom } = BINDINGS[mode];
    const off = Object.keys(DefaultTrackballBindings).map((name) => [name, Binding.Empty]);
    const bindings = {
      ...(Object.fromEntries(off) as typeof DefaultTrackballBindings),
      dragRotate: rotate,
      dragRotateZ: roll,
      dragPan: pan,
      scrollZoom: wheelZoom,
    };
    this.canvas.setAttribs({ trackball: { bindings } });
  }

  /** Make the slab thicker or thinner around its own middle. */
  private resizeSlab(factor: number): void {
    const { near, far, depth } = this.rig.clipping();
    const middle = (near - far) / 2;
    const half = Math.max(0.5, ((near + far) / 2) * factor);
    this.rig.setClipping({
      near: Math.min(depth, middle + half),
      far: Math.min(depth, half - middle),
    });
  }
}
