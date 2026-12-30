import type { MouseMode, RendererName } from '../engine';

const MOUSE = 'heme.mouse';
const SEQUENCE = 'heme.sequence';
const RENDERER = 'heme.renderer';

/** How the mouse works is a habit, so it is remembered in this browser. */
export const readMouseMode = (): MouseMode => (get(MOUSE) === 'pymol' ? 'pymol' : 'simple');
export const rememberMouseMode = (mode: MouseMode): void => set(MOUSE, mode);

/** So is having the sequence at hand. */
export const readSequence = (): boolean => get(SEQUENCE) !== 'off';
export const rememberSequence = (on: boolean): void => set(SEQUENCE, on ? 'on' : 'off');

/** And who draws, because one of the two can be better on this computer. Ours, unless told otherwise. */
export const readRenderer = (): RendererName => (get(RENDERER) === 'molstar' ? 'molstar' : 'heme');
export const rememberRenderer = (name: RendererName): void => set(RENDERER, name);

/** Anything else that is worth keeping in this browser, such as what a student has answered. */
export const read = (key: string): string | null => get(`heme.${key}`);
export const remember = (key: string, value: string): void => set(`heme.${key}`, value);

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    if (value !== get(key)) localStorage.setItem(key, value);
  } catch {
    // Storage can be full or turned off. The choice then lasts until the page is closed.
  }
}
