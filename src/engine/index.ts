import { again } from '../files';
import type { Engine, EngineOptions } from './types';
import { EngineError } from './types';

export * from './types';

/** Mol* is several megabytes, so it loads only when a viewport asks for it (E0-S8). */
export async function createEngine(host: HTMLElement, options: EngineOptions): Promise<Engine> {
  if (options.renderer === 'molstar' && !supportsWebGL2()) {
    throw new EngineError(
      'webgl-unavailable',
      'This browser can’t draw 3D graphics because WebGL 2 is off or missing.',
    );
  }
  const { MolstarEngine } = await again(() => import('./molstar/engine'));
  return MolstarEngine.create(host, options);
}

function supportsWebGL2(): boolean {
  const context = document.createElement('canvas').getContext('webgl2');
  // Browsers cap the number of live contexts, so give this one back.
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return context !== null;
}
