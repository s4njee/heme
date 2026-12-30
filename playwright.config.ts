import { defineConfig, devices } from '@playwright/test';
import type { Options } from './tests/e2e/app';

const chromium = {
  ...devices['Desktop Chrome'],
  // The full browser, because the smaller headless one can't use a real GPU.
  channel: 'chromium',
  launchOptions: {
    args: process.env.CI ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
  },
  viewport: { width: 1280, height: 800 },
};

export default defineConfig<Options>({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  // Every page renders WebGL, and they share one GPU.
  workers: process.env.CI ? 1 : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  // CI has no GPU. Software rendering works, but takes tens of seconds to compile the shaders.
  timeout: process.env.CI ? 180_000 : 30_000,
  // One set of images for every platform: they show only the 3D canvas, which has no text.
  snapshotPathTemplate: '{testDir}/screenshots/{arg}{ext}',
  expect: {
    timeout: process.env.CI ? 60_000 : 5_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.02, stylePath: './tests/e2e/no-text.css' },
  },
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: chromium },
    // The same tests, drawn by our own renderer, which needs a GPU.
    ...(process.env.CI
      ? []
      : [{ name: 'webgpu', use: { ...chromium, renderer: 'heme' as const } }]),
  ],
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
