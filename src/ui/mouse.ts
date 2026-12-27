import type { MouseMode } from '../engine';

type Legend = readonly (readonly [what: string, how: string])[];

/** What the engine's controls do (src/engine/molstar/render/controls.ts), in words. */
export const MOUSE: Record<MouseMode, Legend> = {
  simple: [
    ['Rotate', 'Drag'],
    ['Move', 'Right-drag or Shift-drag'],
    ['Zoom', 'Scroll or pinch'],
    ['Cut open', 'Shift-scroll'],
    ['Roll', 'Alt-drag'],
    ['Select', 'Click'],
    ['Add or remove', 'Shift-click'],
    ['Centre', 'Double-click'],
    ['Menu', 'Right-click'],
  ],
  pymol: [
    ['Rotate', 'Drag'],
    ['Move', 'Middle-drag'],
    ['Zoom', 'Right-drag or pinch'],
    ['Cut open', 'Scroll'],
    ['Near, far plane', 'Shift-right-drag'],
    ['Roll', 'Alt-drag'],
    ['Add or remove', 'Click'],
    ['Centre', 'Middle- or double-click'],
    ['Menu', 'Right-click'],
  ],
};

export const TOUCH: Legend = [
  ['Rotate', 'One finger'],
  ['Move and zoom', 'Two fingers'],
  ['Select', 'Tap'],
  ['Centre', 'Double tap'],
];

export const KEYS: Legend = [
  ['Rotate', 'Arrow keys'],
  ['Move', 'Shift + arrow keys'],
  ['Zoom in or out', '+ or −'],
  ['Zoom to the selection', 'Z'],
  ['Centre the selection', 'C'],
  ['Orient the selection', 'O'],
  ['Reset the view', 'R'],
  ['Click selects atoms, residues…', 'G'],
  ['Measure by clicking', 'M'],
  ['Clear the selection, or stop measuring', 'Esc'],
  ['Go to a scene', 'F1, F2…'],
  ['Store a scene', 'Shift + F1, F2…'],
  ['Next or previous scene', 'Page down or up'],
  ['Undo', 'Ctrl or ⌘ + Z'],
  ['Redo', 'Shift + Ctrl or ⌘ + Z'],
  ['Type a command', '/'],
  ['Show this list', '?'],
];
