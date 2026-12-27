import { GRANULARITIES } from '../engine';
import type { App } from '../state/app';

const DEGREES = 5;
/** While a key is held it repeats some thirty times a second, so each step is smaller. */
const DEGREES_HELD = 2;
const ZOOM = 1.1;
/** Of the depth of the scene. */
const SLIDE = 0.05;

interface Actions {
  showHelp(): void;
  focusPrompt(): void;
}

/** The selection that is marked, which buttons and shortcuts act on, or nothing for everything. */
export function target(app: App): { selection?: string } {
  const active = app.selections().find((selection) => selection.active && selection.atoms > 0);
  return active ? { selection: active.name } : {};
}

/** Keys for the 3D view. They work while it or nothing in particular has the focus. */
export function handleShortcut(event: KeyboardEvent, app: App, actions: Actions): void {
  if (event.defaultPrevented || event.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const at = event.target instanceof HTMLElement ? event.target : document.body;
  if (event.ctrlKey || event.metaKey) {
    // Text fields have an undo of their own.
    const name = at.matches('input, textarea, select') ? null : undoOrRedo(event);
    if (!name) return;
    event.preventDefault();
    if (app.steps()[name] !== null) void app.do({ name, args: {} });
    return;
  }
  const free = at === document.body || at.closest('.viewport-host') !== null;
  if (event.key === '?' && !at.matches('input, textarea, select')) {
    event.preventDefault();
    return actions.showHelp();
  }
  if (!free) return;
  if (event.key === '/') {
    event.preventDefault();
    return actions.focusPrompt();
  }
  const view = app.view();
  if (!view || app.objects().length === 0) return;

  const action = actionFor(event, app, view.clipping.depth);
  if (!action) return;
  event.preventDefault();
  action();
}

/** The browser reloads the page, fills the screen and opens its tools with these. */
const TAKEN = new Set(['F5', 'F11', 'F12']);

/** F-keys are for scenes: those that are called F1 and so on, or else the first, the second… */
function sceneFor(event: KeyboardEvent, app: App): (() => void) | null {
  const { key } = event;
  const scenes = app.scenes();
  if (key === 'PageDown' || key === 'PageUp') {
    if (scenes.length === 0) return null;
    const next = key === 'PageDown' ? 'next' : 'previous';
    return () => void app.do({ name: 'scene', args: { key: next } });
  }
  const number = /^F(\d+)$/.exec(key)?.[1];
  if (!number || TAKEN.has(key)) return null;
  if (event.shiftKey) {
    return () => void app.do({ name: 'scene', args: { key, action: 'store' } });
  }
  const found = scenes.find((one) => one.key === key) ?? scenes[Number(number) - 1];
  return found ? () => void app.do({ name: 'scene', args: { key: found.key } }) : null;
}

function undoOrRedo({ key, shiftKey }: KeyboardEvent): 'undo' | 'redo' | null {
  if (key.toLowerCase() === 'z') return shiftKey ? 'redo' : 'undo';
  return key.toLowerCase() === 'y' && !shiftKey ? 'redo' : null;
}

function actionFor(event: KeyboardEvent, app: App, depth: number): (() => void) | null {
  const arrow = {
    ArrowLeft: ['y', -1, 'x', -1],
    ArrowRight: ['y', 1, 'x', 1],
    ArrowUp: ['x', -1, 'y', 1],
    ArrowDown: ['x', 1, 'y', -1],
  } as const;
  if (event.key in arrow) {
    const [around, turn, along, slide] = arrow[event.key as keyof typeof arrow];
    if (event.shiftKey) {
      return () => app.navigate((engine) => engine.move(along, slide * SLIDE * depth, 0));
    }
    const degrees = event.repeat ? DEGREES_HELD : DEGREES;
    return () => app.navigate((engine) => engine.turn(around, turn * degrees, 0));
  }
  const scene = sceneFor(event, app);
  if (scene) return scene;
  switch (event.key.toLowerCase()) {
    case '+':
    case '=':
      return () => app.navigate((engine) => engine.magnify(ZOOM, 0));
    case '-':
    case '_':
      return () => app.navigate((engine) => engine.magnify(1 / ZOOM, 0));
    case 'z':
      return () => void app.do({ name: 'zoom', args: target(app) });
    case 'c':
      return () => void app.do({ name: 'center', args: target(app) });
    case 'o':
      return () => void app.do({ name: 'orient', args: target(app) });
    case 'r':
      return () => void app.do({ name: 'reset', args: {} });
    case 'g': {
      const now = GRANULARITIES.indexOf(app.view()!.granularity);
      const next = GRANULARITIES[(now + 1) % GRANULARITIES.length]!;
      return () =>
        void app.do({ name: 'set', args: { name: 'mouse_selection_mode', value: next } });
    }
    case 'm':
      return () => (app.mode()?.kind === 'measure' ? app.setMode(null) : app.measure());
    case 'escape': {
      const mode = app.mode();
      if (mode?.kind === 'measure' && mode.measuring.clicked.length > 0) {
        return () => app.measure({ clicked: [], problem: '' });
      }
      if (mode) return () => app.setMode(null);
      if (app.selections().some(({ active }) => active)) {
        return () => void app.do({ name: 'deselect', args: {} });
      }
      return app.focused() ? () => void app.do({ name: 'unfocus', args: {} }) : null;
    }
    default:
      return null;
  }
}
