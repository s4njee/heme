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

test('says so when the browser has no WebGL 2', async ({ app, page }) => {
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

test('recovers after the browser takes the GPU away', async ({ app, page }) => {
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
