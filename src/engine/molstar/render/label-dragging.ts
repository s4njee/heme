import type { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { Vec3, Vec4 } from 'molstar/lib/mol-math/linear-algebra';

/** A label where it is drawn. */
export interface DrawnLabel {
  readonly text: string;
  /** Before it is lifted towards the viewer. */
  readonly at: Vec3;
  readonly lift: number;
  /** Of the letters. All of these are in ångströms. */
  readonly height: number;
}

export interface Draggable<L extends DrawnLabel> {
  /** Those that can be dragged. */
  labels(): readonly L[];
  /** Draw a label this far from where it was, for now. */
  move(label: L, by: Vec3): void;
  /** It was let go there, or for null, it should be back where it was. */
  drop(label: L, by: Vec3 | null): void;
}

/** Letters are about half as wide as they are high. */
const WIDTH = 0.5;
/** Small labels can still be hit with a finger. In pixels. */
const SMALLEST = 14;
/** Less than that is a click. */
const MOVED = 3;

interface Hit<L> {
  readonly label: L;
  /** Where it is on the screen: x and y in pixels of the canvas, and how deep. */
  readonly screen: Vec4;
}

/** Drags labels across the screen, and keeps those drags from turning the scene. */
export class LabelDragging<L extends DrawnLabel> {
  private held: (Hit<L> & { x: number; y: number; by: Vec3 | null; pointer: number }) | null = null;
  /** The button was just released, which Mol* would take for a click. */
  private letGo = false;
  private readonly stop = new AbortController();

  constructor(
    private readonly host: HTMLElement,
    private readonly camera: Camera,
    private readonly target: Draggable<L>,
  ) {
    const { signal } = this.stop;
    const capture = { capture: true, signal };
    host.addEventListener('pointerdown', (event) => this.press(event), capture);
    window.addEventListener('pointermove', (event) => this.move(event), capture);
    window.addEventListener('pointerup', (event) => this.release(event, false), capture);
    window.addEventListener('pointercancel', (event) => this.release(event, true), capture);
    window.addEventListener('keydown', (event) => this.cancel(event), capture);
    // Mol* listens to these, which come right after those of the pointer.
    for (const type of ['mousedown', 'mousemove', 'touchstart', 'touchmove']) {
      window.addEventListener(type, (event) => this.held && event.stopPropagation(), {
        ...capture,
        passive: true,
      });
    }
    for (const type of ['mouseup', 'touchend']) {
      window.addEventListener(type, (event) => this.swallow(event), capture);
    }
  }

  dispose(): void {
    if (this.held) this.target.drop(this.held.label, null);
    this.held = null;
    this.host.style.cursor = '';
    this.stop.abort();
  }

  private swallow(event: Event): void {
    if (!this.letGo) return;
    this.letGo = false;
    event.stopPropagation();
  }

  private press(event: PointerEvent): void {
    this.letGo = false;
    if (this.held || event.button !== 0 || !event.isPrimary) return;
    const hit = this.at(event);
    if (!hit) return;
    this.held = { ...hit, x: event.clientX, y: event.clientY, by: null, pointer: event.pointerId };
    this.host.style.cursor = 'grabbing';
  }

  private move(event: PointerEvent): void {
    const { held } = this;
    if (!held) {
      const inside = event.target instanceof Node && this.host.contains(event.target);
      if (inside && event.buttons === 0) this.host.style.cursor = this.at(event) ? 'grab' : '';
      return;
    }
    if (event.pointerId !== held.pointer) return;
    const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
    if (!held.by && Math.hypot(dx, dy) < MOVED) return;
    held.by = this.across(held.label.at, dx, dy);
    this.target.move(held.label, held.by);
  }

  private release(event: PointerEvent, cancelled: boolean): void {
    const { held } = this;
    if (!held || event.pointerId !== held.pointer) return;
    this.held = null;
    this.letGo = true;
    this.host.style.cursor = cancelled ? '' : 'grab';
    if (held.by) this.target.drop(held.label, cancelled ? null : held.by);
  }

  private cancel(event: KeyboardEvent): void {
    const { held } = this;
    if (event.key !== 'Escape' || !held) return;
    event.stopPropagation();
    this.held = null;
    this.letGo = true;
    this.host.style.cursor = '';
    if (held.by) this.target.drop(held.label, null);
  }

  /** Pixels of the canvas for each of the page. */
  private scale(): { left: number; top: number; ratio: number } {
    const { left, top, width } = this.host.getBoundingClientRect();
    return { left, top, ratio: this.camera.viewport.width / width };
  }

  /** The label under the pointer. Of several, the one in front. */
  private at({ clientX, clientY }: MouseEvent): Hit<L> | null {
    const { left, top, ratio } = this.scale();
    const { viewport } = this.camera;
    const x = viewport.x + (clientX - left) * ratio;
    const y = viewport.y + viewport.height - (clientY - top) * ratio;
    const { position, up } = this.camera.state;
    let best: Hit<L> | null = null;
    for (const label of this.target.labels()) {
      const towards = Vec3.sub(Vec3(), position, label.at);
      Vec3.normalize(towards, towards);
      const lifted = Vec3.scaleAndAdd(Vec3(), label.at, towards, label.lift);
      const screen = this.camera.project(Vec4(), lifted);
      if (screen[2]! < 0 || screen[2]! > 1) continue;
      const above = Vec3.scaleAndAdd(Vec3(), lifted, up, label.height);
      const edge = this.camera.project(Vec4(), above);
      const height = Math.hypot(edge[0]! - screen[0]!, edge[1]! - screen[1]!);
      const width = height * WIDTH * label.text.length;
      const least = SMALLEST * ratio;
      if (Math.abs(x - screen[0]!) > Math.max(width, least) / 2) continue;
      if (Math.abs(y - screen[1]!) > Math.max(height, least) / 2) continue;
      if (!best || screen[2]! < best.screen[2]!) best = { label, screen };
    }
    return best;
  }

  /** What a distance on the screen is in the scene, as far away as `place`. */
  private across(place: Vec3, dx: number, dy: number): Vec3 {
    const { ratio } = this.scale();
    const screen = this.camera.project(Vec4(), place);
    const at = (x: number, y: number) =>
      this.camera.unproject(Vec3(), Vec3.create(x, y, screen[2]!));
    const from = at(screen[0]!, screen[1]!);
    return Vec3.sub(Vec3(), at(screen[0]! + dx * ratio, screen[1]! - dy * ratio), from);
  }
}
