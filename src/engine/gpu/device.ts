/** Why this browser or computer can't draw with WebGPU, or null if there is no telling yet. */
export class NoWebGPU extends Error {}

/** The largest things that this graphics card can hold. The defaults are small. */
const LIMITS = ['maxTextureDimension2D', 'maxBufferSize', 'maxStorageBufferBindingSize'] as const;

export async function openDevice(): Promise<GPUDevice> {
  if (!('gpu' in navigator) || !navigator.gpu) {
    throw new NoWebGPU(
      window.isSecureContext
        ? 'This browser doesn’t have WebGPU.'
        : 'Browsers only allow WebGPU on secure pages.',
    );
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  // Without a card, the processor does its work. That is slow, and Mol* asks less of it.
  if (!adapter || adapter.info?.isFallbackAdapter) {
    throw new NoWebGPU('The browser found no graphics card that it can use.');
  }
  try {
    return await adapter.requestDevice({
      requiredLimits: Object.fromEntries(LIMITS.map((limit) => [limit, adapter.limits[limit]])),
    });
  } catch (cause) {
    throw new NoWebGPU('The graphics card is busy or was turned off for this page.', { cause });
  }
}
