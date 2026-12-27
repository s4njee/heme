import { DefaultPickOptions } from 'molstar/lib/mol-canvas3d/passes/pick';
import { PluginContext } from 'molstar/lib/mol-plugin/context';
import { Color } from 'molstar/lib/mol-util/color';
import { EngineError, type EngineOptions } from '../../types';
import { AtomColorThemeProvider } from './color-theme';
import { PuttyThemeProvider } from './putty';
import { LABELS } from './labels';
import { SURFACES } from './surface/representation';

/** PyMOL's pink. No chain or element has it. */
const SelectionColor = Color(0xff3399);

/**
 * How many frames to wait for the GPU to say what is under the pointer. Mol* gives up after 5,
 * which on slow graphics means hovering never identifies anything.
 */
DefaultPickOptions.maxAsyncReadLag = 60;

/** A headless plugin: Mol*'s state and canvas, with none of its actions, panels or key bindings. */
export async function createPlugin(
  host: HTMLElement,
  options: EngineOptions,
): Promise<PluginContext> {
  const plugin = new PluginContext({
    actions: [],
    animations: [],
    behaviors: [],
    canvas3d: {
      // Heme decides where the camera goes (camera.ts).
      camera: { helper: { axes: { name: 'off', params: {} } }, manualReset: true },
      cameraFog: { name: 'on', params: { intensity: 30 } },
      renderer: {
        backgroundColor: Color(options.background),
        highlightStrength: 0.35,
        selectColor: SelectionColor,
        selectStrength: 0.3,
      },
      marking: { selectEdgeColor: SelectionColor, edgeScale: 1 },
    },
  });
  await plugin.init();
  const { registry, themes } = plugin.representation.structure;
  themes.colorThemeRegistry.add(AtomColorThemeProvider);
  themes.sizeThemeRegistry.add(PuttyThemeProvider);
  for (const own of [...SURFACES, LABELS]) registry.add(own);
  if (!(await plugin.mountAsync(host))) {
    plugin.dispose();
    throw new EngineError('webgl-unavailable', 'The 3D view couldn’t start on this graphics card.');
  }
  return plugin;
}
