import { again } from '../../../files';
import { DefaultPickOptions } from 'molstar/lib/mol-canvas3d/passes/pick';
import { PluginContext } from 'molstar/lib/mol-plugin/context';
import { Color } from 'molstar/lib/mol-util/color';
import { NoWebGPU } from '../../gpu/device';
import { EngineError, type EngineOptions } from '../../types';
import { AtomColorThemeProvider } from './color-theme';
import { PuttyThemeProvider } from './putty';
import { LABELS } from './labels';
import { SURFACES } from './surface/representation';
import { MolstarStage, type Stage } from './stage';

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
  onLost: () => void,
): Promise<{ plugin: PluginContext; stage: Stage }> {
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
  try {
    return { plugin, stage: await mount(plugin, host, options, onLost) };
  } catch (error) {
    plugin.dispose();
    throw error;
  }
}

async function mount(
  plugin: PluginContext,
  host: HTMLElement,
  { renderer }: EngineOptions,
  onLost: () => void,
): Promise<Stage> {
  if (renderer === 'heme') {
    try {
      const { GpuStage } = await again(() => import('./webgpu/stage'));
      return await GpuStage.mount(plugin, host, onLost);
    } catch (cause) {
      const expected = cause instanceof NoWebGPU || cause instanceof EngineError;
      if (!expected) console.error(cause);
      const why = expected ? cause.message : 'It couldn’t start.';
      throw new EngineError('webgpu-unavailable', why, { cause });
    }
  }
  if (await plugin.mountAsync(host)) return new MolstarStage(plugin);
  throw new EngineError('webgl-unavailable', 'The 3D view couldn’t start on this graphics card.');
}
