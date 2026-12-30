import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import type { Loci } from 'molstar/lib/mol-model/loci';
import { ButtonsType } from 'molstar/lib/mol-util/input/input-observer';
import type { Pick as AppPick } from '../../types';

export type ClickEvent = Canvas3D.ClickEvent;

const DOUBLE_CLICK_MS = 350;
const DOUBLE_CLICK_PIXELS = 6;

/** Mol*'s events don't say when they happened. */
const times = new WeakMap<ClickEvent, number>();

/** A click as the app sees it. `before` is the click that came before this one, if any. */
export function toPick(
  event: ClickEvent,
  before: ClickEvent | null,
  host: DOMRect,
  now = performance.now(),
): Omit<AppPick, 'atom' | 'selected'> {
  const { button, modifiers, page } = event;
  const [x = 0, y = 0] = page ?? [];
  times.set(event, now);
  const near =
    !!before?.page && Math.hypot(x - before.page[0]!, y - before.page[1]!) <= DOUBLE_CLICK_PIXELS;
  const soon = !!before && now - (times.get(before) ?? -Infinity) <= DOUBLE_CLICK_MS;
  // On a Mac, Control turns a click into a right click.
  const secondary = button === ButtonsType.Flag.Secondary || modifiers.control;
  return {
    button: secondary ? 'right' : button === ButtonsType.Flag.Auxilary ? 'middle' : 'left',
    double: near && soon && before.button === button,
    extend: modifiers.shift,
    x: host.left + x,
    y: host.top + y,
  };
}

/**
 * Mol* gives up on a reading after five looks and one frame, whichever takes longer. These are
 * beyond both. Time alone won't do: on a busy graphics card, one look can take over a second.
 */
const LOOKS = 10;
const GIVE_UP_MS = 100;

/**
 * What is really under a click or a resting pointer that seemed to hit nothing.
 *
 * Moving the pointer makes Mol* read what is under it in the background. A click before that has
 * finished finds nothing, which is common on a slow computer. Asking until Mol* has an answer, or
 * gives up on that reading, makes the next look a true one.
 */
export function lookAgain(
  canvas: Picking,
  page: NonNullable<ClickEvent['page']>,
  now: () => number = () => performance.now(),
): Loci {
  const reading = canvas.asyncIdentify(page);
  const end = now() + GIVE_UP_MS;
  for (let i = 0; i < LOOKS || now() < end; i++) if (reading?.tryGet() !== 'pending') break;
  return canvas.getLoci(canvas.identify(page)?.id).loci;
}

/** Long enough that a moving pointer doesn't count, short enough not to be noticed. */
const REST_MS = 120;

/**
 * Does something once the pointer rests over the view.
 *
 * On a slow computer, Mol* gives up reading what is under the pointer, and doesn't try again until
 * the pointer moves. Looking again takes a moment, so it has to wait until the pointer is still.
 */
export class Rest {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = '';

  /** `left` is for when the pointer leaves: Mol* only says so when it found something itself. */
  constructor(
    private readonly host: HTMLElement,
    private readonly left: () => void,
  ) {
    host.addEventListener('pointermove', this.moved, true);
    host.addEventListener('pointerdown', this.cancel, true);
    host.addEventListener('pointerleave', this.leave);
  }

  /** Looking can take a while. `isStill` tells whether the pointer has rested all that time. */
  then(act: (isStill: () => boolean) => void): void {
    this.cancel();
    const timer = setTimeout(() => act(() => this.timer === timer), REST_MS);
    this.timer = timer;
  }

  readonly cancel = (): void => {
    clearTimeout(this.timer);
    this.timer = undefined;
  };

  dispose(): void {
    this.cancel();
    this.host.removeEventListener('pointermove', this.moved, true);
    this.host.removeEventListener('pointerdown', this.cancel, true);
    this.host.removeEventListener('pointerleave', this.leave);
  }

  private readonly leave = (): void => {
    this.cancel();
    this.left();
  };

  /** Browsers also report moves to the same place, for example when the page changes. */
  private readonly moved = ({ clientX, clientY }: PointerEvent): void => {
    const at = `${clientX} ${clientY}`;
    if (at !== this.last) this.cancel();
    this.last = at;
  };
}

type Picking = Pick<Canvas3D, 'asyncIdentify' | 'identify' | 'getLoci'>;
