import { readFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';
import type { App } from './app';
import { expect, test } from './app';

/** Longer than the camera takes to move. */
const SETTLED = 700;

/** Run a command, and compare the picture: more closely than usual, as this is about colour. */
async function look(app: App, command: string, screenshot: string): Promise<void> {
  await app.run(command);
  await app.page.waitForTimeout(SETTLED);
  await expect(app.canvas).toHaveScreenshot(`${screenshot}.png`, { threshold: 0.1 });
}

async function open(app: App, id: string): Promise<void> {
  await app.page.goto(`/#/${id}`);
  await app.idle();
  await expect(app.log).toContainText(/atoms/);
}

const legend = (app: App): Locator =>
  app.page.getByRole('complementary', { name: 'What the colours mean' });

test('by hydrophobicity and electrostatics on a surface, each with a legend', async ({ app }) => {
  await app.open();
  await expect(legend(app)).toBeHidden();
  await look(
    app,
    'show surface, polymer; color by hydrophobicity, polymer',
    'color-hydrophobicity',
  );
  await expect(legend(app)).toContainText('Kyte–Doolittle');
  await look(app, 'color by electrostatic, polymer', 'color-electrostatic');
  await expect(legend(app)).toContainText('Rough estimate, from charged groups only');
  await expect(legend(app)).not.toContainText('Kyte–Doolittle');
  await app.run('set legend, off');
  await expect(legend(app)).toBeHidden();
});

test('by secondary structure, along chains, and by B-factor', async ({ app }) => {
  await app.open();
  await look(app, 'color by ss', 'color-secondary-structure');
  await look(app, 'util.chainbow', 'color-rainbow');
  await expect(legend(app)).toContainText('N-terminus');
  await look(app, 'color by b_factor', 'color-b-factor');
  await expect(legend(app)).toContainText('B-factor (Å²)');
});

test('by type of residue on black, and in darker colours on white', async ({ app }) => {
  await app.open();
  await look(app, 'color by residue_type', 'color-residue-type');
  await look(app, 'bg_color white', 'color-residue-type-white');
  await expect(legend(app)).toContainText('Aromatic');
});

test('elements with carbons of one colour, and colours of one’s own', async ({ app }) => {
  await open(app, '1crn');
  await look(app, 'as sticks; util.cbag', 'color-green-carbons');
  await look(
    app,
    'set_color mine, [0.2, 0.9, 0.9]; spectrum resi, white_mine, minimum=10, maximum=30',
    'color-spectrum',
  );
  await expect(legend(app)).toContainText('≤ 10');
});

test('predictions show confidence, and ensembles their states', async ({ app }) => {
  await open(app, 'P01308');
  await app.run('color by b_factor');
  await expect(legend(app)).toContainText('Very high, over 90');
  await app.run('delete all');
  await open(app, '1d3z');
  await app.run('color by state');
  await expect(legend(app)).toContainText('State');
  await look(app, 'set state, 5', 'color-state');
});

test('the menu colours the selection, or everything that is on', async ({ app, page }) => {
  await app.open();
  const button = page.getByRole('button', { name: 'Colour', exact: true });
  await button.click();
  const menu = page.getByRole('menu', { name: 'Colour' });
  await expect(menu).toContainText('everything shown');
  // Neither would change anything here.
  await expect(menu.getByRole('menuitem', { name: 'Object' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'State' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Charge' }).click();
  await expect(menu).toBeHidden();
  await expect(app.log).toContainText('color by charge');
  await expect(legend(app)).toContainText('Histidine, partly positive');

  await app.run('select site, chain A');
  await button.click();
  await menu.getByLabel('Another colour').fill('#123456');
  await expect(app.log).toContainText('color #123456, site');
  await app.run('color by polarity, solvent');
  await expect(app.log).toContainText('Nothing in “solvent” is a known amino acid.');
});

test('saves a picture with its legend, on white, as it is on screen', async ({ app, page }) => {
  await app.open();
  await app.run('color by entity; clip slab, 12');
  await page.waitForTimeout(SETTLED);
  const save = async (command: string) => {
    const [download] = await Promise.all([page.waitForEvent('download'), app.run(command)]);
    return { name: download.suggestedFilename(), data: await readFile(await download.path()) };
  };
  const plain = await save('png plain, white, legend=off');
  expect(plain.name).toBe('plain.png');
  // The view goes back to how it was.
  await expect(app.canvas).toHaveScreenshot('clipped-on-black.png');
  expect(plain.data).toMatchSnapshot('picture-on-white.png', { maxDiffPixelRatio: 0.02 });
  const explained = await save('png explained, white');
  expect(explained.data.equals(plain.data)).toBe(false);
  // What the picture shows is what a white view shows.
  await app.run('bg_color white');
  await page.waitForTimeout(SETTLED);
  await expect(app.canvas).toHaveScreenshot('clipped-on-white.png');
});
