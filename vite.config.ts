import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vitest/config';

// Mol* has circular imports. Without this, flattening them into one file can run a module before
// the ones it needs, and the engine fails to start.
const output = { strictExecutionOrder: true };

export default defineConfig({
  // Relative URLs, so the build works from any folder of a static host.
  base: './',
  plugins: [solid()],
  build: {
    target: 'es2024',
    // Mol* is one large lazy chunk on purpose; its size is tracked in docs/spike-m0.md.
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { output },
  },
  optimizeDeps: { rolldownOptions: { output } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // Some work on whole proteins, which takes a while on a busy machine.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Mol* ships ES modules without `"type": "module"`, so Node can't load them unaided.
    server: { deps: { inline: [/molstar/] } },
  },
});
