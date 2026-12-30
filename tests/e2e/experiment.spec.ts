import type { Page } from '@playwright/test';
import { asBinary, mapOfAtom } from '../density-map';
import { expect, test } from './app';

const headers = { 'access-control-allow-origin': '*' };

/** A map with nothing but the zinc of 4INS chain B, which is at 0, 0, 7.9 Å. */
async function serveMap(page: Page): Promise<string[]> {
  const asked: string[] = [];
  const text = mapOfAtom([0, 1, 2], '2Fo-Fc', [-6, -5, 3.891]);
  // At its full detail, unlike the one for unit tests.
  const map = asBinary(text.replace('sigma_sampled 0.1', 'sigma_sampled 0.2'));
  const entry = {
    exptl: [{ method: 'X-RAY DIFFRACTION' }],
    rcsb_accession_info: { has_released_experimental_data: 'Y' },
  };
  await page.route('https://data.rcsb.org/graphql', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ headers: { ...headers, 'access-control-allow-headers': '*' } })
      : route.fulfill({ headers, json: { data: { entry } } }),
  );
  await page.route('https://maps.rcsb.org/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ headers, body: map });
  });
  return asked;
}

test('shows the density around a ligand, and says whether it supports it', async ({
  app,
  page,
}) => {
  const asked = await serveMap(page);
  await page.goto('/#/4ins');
  await app.idle();
  await app.run('hide everything; set legend, off');
  await page.getByRole('button', { name: 'Analysis' }).click();
  const panel = page.getByRole('complementary', { name: 'Analysis' });
  await panel
    .getByRole('combobox', { name: 'Analysis' })
    .selectOption({ label: 'Electron density' });
  const around = page.getByRole('region', { name: 'Show density' });
  await around.getByTitle(/chain B/).click();
  await expect(app.log).toContainText('zoom ');
  await app.idle();
  await expect(app.log).toContainText('2Fo–Fc of 4INS at 1.0σ');
  expect(asked).toHaveLength(1);

  const map = page.getByRole('region', { name: 'density', exact: true });
  await expect(map).toContainText('above 1σ');
  await app.run('isolevel density, 3; orient resn ZN and chain B, 2');
  await expect(map.getByRole('slider')).toHaveValue('3');
  await app.settled();
  // Only the mesh, since the zinc itself would hide it.
  await expect(app.canvas).toHaveScreenshot('density-zinc.png', {
    mask: [app.options],
    maxDiffPixels: 300,
  });

  await panel.getByText('Surface', { exact: true }).click();
  await expect(app.log).toContainText('contour surface');
  await app.idle();
  expect(asked).toHaveLength(1);
  await page.getByRole('button', { name: 'Remove density' }).click();
  await expect(map).toHaveCount(0);
  await app.run('undo');
  await expect(map).toHaveCount(1);
});

test('shows density as mist, which Mol* leaves as a mesh', async ({ app, page, renderer }) => {
  await serveMap(page);
  await page.goto('/#/4ins');
  await app.idle();
  await app.run('hide everything; set legend, off; density resn ZN and chain B');
  await app.run('zoom resn ZN and chain B, 2');
  await app.settled();
  /** How many pixels are blue, and which shares are faint and are holes in the middle. */
  const blue = async () => {
    const picture = await app.canvas.screenshot({ mask: [app.options], maskColor: '#000' });
    return page.evaluate(
      async (data) => {
        const image = await createImageBitmap(await (await fetch(data)).blob());
        const sheet = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        sheet.drawImage(image, 0, 0);
        const { data: pixels } = sheet.getImageData(0, 0, image.width, image.height);
        const places: [x: number, y: number][] = [];
        let soft = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const b = pixels[i + 2]!;
          if (b < 25 || b < pixels[i]! + 8) continue;
          places.push([(i / 4) % image.width, Math.floor(i / 4 / image.width)]);
          if (b < 140) soft++;
        }
        const count = Math.max(1, places.length);
        const mean = (axis: 0 | 1) => places.reduce((sum, at) => sum + at[axis], 0) / count;
        const [x, y, reach] = [mean(0), mean(1), Math.sqrt(count / Math.PI) / 2];
        const inside = places.filter((at) => Math.hypot(at[0] - x, at[1] - y) < reach).length;
        return { all: places.length, soft: soft / count, holes: 1 - inside / (count / 4) };
      },
      `data:image/png;base64,${picture.toString('base64')}`,
    );
  };
  const mesh = await blue();
  expect(mesh.all).toBeGreaterThan(100);

  if (renderer === 'molstar') {
    await app.run('contour mist');
    await expect(app.log).toContainText('Mist can only be seen with Heme’s own renderer');
    await app.settled();
    expect((await blue()).all).toBeGreaterThan(100);
    return;
  }
  await page.getByRole('button', { name: 'Analysis' }).click();
  const panel = page.getByRole('complementary', { name: 'Analysis' });
  await panel
    .getByRole('combobox', { name: 'Analysis' })
    .selectOption({ label: 'Electron density' });
  await panel.getByText('Mist', { exact: true }).click();
  await expect(app.log).toContainText('contour mist');
  await app.settled();
  const mist = await blue();
  // A cloud has no gaps, and an edge that fades.
  expect(mist.all).toBeGreaterThan(mesh.all / 2);
  expect(mesh.holes).toBeGreaterThan(0.12);
  expect(mist.holes).toBeLessThan(0.06);
  expect(mist.soft).toBeGreaterThan(0.25);

  await app.run('disable density');
  await app.settled();
  expect((await blue()).all).toBeLessThan(mesh.all / 10);
  await app.run('undo; undo');
  await app.settled();
  expect((await blue()).holes).toBeCloseTo(mesh.holes, 1);
});

test('says why an entry has no density', async ({ app, page }) => {
  await app.open();
  await page.route('https://data.rcsb.org/graphql', (route) =>
    route.fulfill({
      headers: { ...headers, 'access-control-allow-headers': '*' },
      json: { data: { entry: { exptl: [{ method: 'X-RAY DIFFRACTION' }] } } },
    }),
  );
  await app.run('density resn HEM');
  await expect(app.log).toContainText('only its coordinates were deposited');
});

test('colours each copy of an assembly by itself', async ({ app, page }) => {
  await page.goto('/#/4ins');
  await app.idle();
  await app.run('set assembly, 3; set legend, off');
  await page.getByRole('button', { name: 'Colour each of the 3 copies' }).click();
  await app.idle();
  await app.run('color red, copy 2');
  await app.settled();
  await expect(app.canvas).toHaveScreenshot('insulin-copies.png', { mask: [app.options] });
  await page.getByRole('button', { name: 'Expand 4ins' }).click();
  await expect(page.getByRole('button', { name: 'Select copy 3 of 4ins' })).toBeVisible();
});

test('puts the neighbours in the crystal around a molecule', async ({ app, page }) => {
  await page.goto('/#/1lyz');
  await app.idle();
  await page.getByRole('button', { name: 'Actions 1lyz' }).click();
  await page.getByRole('menuitem', { name: 'Neighbours' }).click();
  await expect(app.log).toContainText('color grey60, 1lyz_neighbours');
  await app.idle();
  await expect(app.objects).toContainText('12 objects');
  await page.getByRole('button', { name: 'Actions 1lyz', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Unit cell' }).click();
  await expect(app.log).toContainText('show cell, 1lyz');
  await page.getByRole('button', { name: 'Remove 1lyz_neighbours', exact: true }).click();
  await expect(app.objects).not.toContainText('12 objects');
});
