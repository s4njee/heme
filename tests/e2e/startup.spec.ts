import type { Page } from '@playwright/test';
import { expect, test } from './app';

test('the interface appears before the 3D engine has downloaded', async ({ app, page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/assets\/engine-.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/#/4hhb');
  await expect(page.getByRole('heading', { name: 'Heme' })).toBeVisible();
  await expect(app.view).toContainText('Starting the 3D view');
  release();
  await app.idle();
  await expect(app.objects).toContainText('4hhb');
});

test('says so when the browser has no WebGL 2', async ({ app, page, renderer }) => {
  test.skip(renderer !== 'molstar', 'our own renderer doesn’t use WebGL: see renderer.spec.ts');
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      return args[0] === 'webgl2'
        ? null
        : (original as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof original;
  });
  await page.goto('/#/4hhb');
  await expect(app.view.getByRole('alert')).toContainText('WebGL 2 is off or missing');
  await expect(app.log).toContainText('WebGL 2 is off or missing');
});

test('recovers after the browser takes the GPU away', async ({ app, page, renderer }) => {
  test.skip(renderer !== 'molstar', 'our own renderer doesn’t use WebGL: see renderer.spec.ts');
  await app.open();
  await app.run('as spheres, polymer');
  await app.canvas.evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(app.view.getByRole('alert')).toContainText('The 3D view stopped');
  await page.getByRole('button', { name: 'Reload the view' }).click();
  await app.idle();
  await expect(app.view.getByRole('alert')).toBeHidden();
  await expect(app.objects).toContainText('4hhb');
  await expect(page.getByRole('button', { name: 'Spheres', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(app.canvas).toHaveScreenshot('hemoglobin-spheres.png');
});

/** Right after an update, a host can send its start page in place of a file it doesn’t have yet. */
async function missAtFirst(page: Page, file: RegExp, times: number): Promise<() => number> {
  let asked = 0;
  await page.route(file, (route) =>
    ++asked > times
      ? route.continue()
      : route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  return () => asked;
}

const WRONG_FILE = [/Failed to load module script/, /Failed to fetch dynamically imported module/];

for (const [name, file] of [
  ['the interface', /assets\/heme-.*\.js$/],
  ['the 3D engine', /assets\/engine-.*\.js$/],
  ['the program for surfaces', /assets\/worker-.*\.js$/],
] as const) {
  test(`tries again when ${name} is missing at first`, async ({ app, page }) => {
    app.expectedErrors.push(...WRONG_FILE);
    const asked = await missAtFirst(page, file, 2);
    await page.goto('/#/4hhb');
    await app.idle();
    await app.run('as surface, chain A');
    await expect(app.log).not.toContainText(/didn’t/);
    expect(asked()).toBeGreaterThan(2);
  });
}

test('starts again when its design is missing at first', async ({ app, page }) => {
  await missAtFirst(page, /assets\/heme-.*\.css$/, 1);
  await page.goto('/#/4hhb');
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden', { timeout: 15_000 });
  await app.idle();
  await expect(app.objects).toContainText('4hhb');
});

test('tries again when the Learn panel is missing at first', async ({ app, page }) => {
  app.expectedErrors.push(...WRONG_FILE);
  await missAtFirst(page, /assets\/LearnPanel-.*\.js$/, 2);
  await app.open();
  await app.run('learn amino_acids');
  const panel = page.getByRole('complementary', { name: 'Learn' });
  await expect(panel).toContainText('Loading…');
  await expect(panel.getByRole('combobox', { name: 'Learn about' })).toBeVisible();
});
