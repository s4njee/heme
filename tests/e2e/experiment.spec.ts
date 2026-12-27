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
  await page.waitForTimeout(600); // the camera is still moving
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
  await page.waitForTimeout(600); // the camera is still moving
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
