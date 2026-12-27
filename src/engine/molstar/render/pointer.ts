import type { Canvas3D } from 'molstar/lib/mol-canvas3d/canvas3d';
import { ButtonsType } from 'molstar/lib/mol-util/input/input-observer';
import type { Pick } from '../../types';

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
): Omit<Pick, 'atom' | 'selected'> {
  const { button, modifiers, page } = event;
  const [x = 0, y = 0] = page ?? [];
  const now = performance.now();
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
