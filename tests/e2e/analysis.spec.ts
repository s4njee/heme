import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { type App, expect, test } from './app';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Analysis' });

async function show(app: App, analysis: string) {
  const { page } = app;
  if (!(await panel(page).isVisible())) {
    await page.getByRole('button', { name: 'Analysis', exact: true }).click();
  }
  await panel(page).getByRole('combobox', { name: 'Analysis' }).selectOption({ label: analysis });
}

/** Put the pointer somewhere in a plot, from 0 to 1 across and down. */
async function pointAt(app: App, x: number, y: number) {
  const box = (await panel(app.page).locator('.plot-area').boundingBox())!;
  await app.page.mouse.move(box.x + box.width * x, box.y + box.height * y);
}

async function saved(app: App, button: string): Promise<{ name: string; data: Buffer }> {
  const [download] = await Promise.all([
    app.page.waitForEvent('download'),
    panel(app.page).getByRole('button', { name: button, exact: true }).click(),
  ]);
  return { name: download.suggestedFilename(), data: await readFile(await download.path()) };
}

test('a click on a ligand looks at it, and Escape goes back', async ({ app, page }) => {
  await app.open();
  await app.run('hide everything; show sticks, resn HEM and chain A');
  await app.run('zoom resn HEM and chain A and name FE, 6');
  await page.waitForTimeout(450);
  const { x, y, width, height } = (await app.canvas.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(app.log).toContainText('focus 4hhb and chain A and resi 142');
  await app.idle();

  const close = panel(page).getByRole('region', { name: 'HEM 142, chain A' });
  await expect(
    close.getByRole('row', { name: /A\/HIS 87 Metal coordination 2\.1 Å/ }),
  ).toBeVisible();
  await expect(close.getByRole('img', { name: /Flat drawing of HEM 142/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Interactions' }).first()).toContainText('focus');

  // The drawing is linked with the 3D view.
  await close.locator('.plot-mark').filter({ hasText: 'His 87' }).click();
  await expect(app.log).toContainText('select sele, 4hhb and chain A and resi 87');
  await app.idle();

  await page.getByRole('application').focus();
  await page.keyboard.press('Escape');
  await app.idle();
  await page.keyboard.press('Escape');
  await expect(app.log).toContainText('unfocus');
  await expect(close).toBeHidden();
  await page.getByRole('button', { name: 'Undo unfocus' }).click();
  await expect(close).toBeVisible();
});

test('types of interactions can be turned off, and the legend follows', async ({ app, page }) => {
  await app.open();
  await app.run('focus resn HEM and chain A');
  const legend = page.getByRole('complementary', { name: 'What the colours mean' });
  await expect(legend).toContainText('Hydrophobic contacts');
  await panel(page).getByRole('checkbox', { name: 'Hydrophobic contacts' }).uncheck();
  await expect(legend).not.toContainText('Hydrophobic contacts');
  await expect(legend).toContainText('Metal coordination');
  await expect(app.log).toContainText('hide_interactions hydrophobic, focus');
  // The flat drawing leaves them out as well, but not the residues.
  await app.run('disable focus');
  await expect(legend).toBeHidden();
});

test('an interface has two sides and an area', async ({ app, page }) => {
  await app.open();
  await show(app, 'Ligand or interface');
  const chooser = panel(page).getByRole('region', { name: 'Interface' });
  await chooser
    .getByRole('combobox', { name: 'Other side' })
    .selectOption({ label: '4hhb, chain B' });
  await chooser.getByRole('button', { name: 'Show' }).click();
  await app.idle();
  const close = panel(page).getByRole('region', { name: 'Chain A and chain B' });
  await expect(close).toContainText('Interface area');
  await expect(close).toContainText('828 Å²');
  await expect(close.getByRole('table')).toHaveCount(2);
  await expect(close.getByRole('table', { name: 'Chain B' })).toContainText('B/');
  const { name, data } = await saved(app, 'Save as CSV');
  expect(name).toBe('4hhb-interface.csv');
  expect(data.toString()).toContain('buried (Å²)');
  await close.getByRole('button', { name: 'Done' }).click();
  await expect(close).toBeHidden();
});

test('the Ramachandran plot selects what is clicked, and is saved', async ({ app, page }) => {
  await app.open();
  await show(app, 'Ramachandran plot');
  await expect(panel(page).getByRole('img', { name: /566 residues, 18 outliers/ })).toBeVisible();
  await panel(page)
    .getByRole('combobox', { name: 'Of which part' })
    .selectOption('4hhb and chain A');
  await panel(page).getByRole('button', { name: 'Gly', exact: true }).click();
  await expect(panel(page).getByRole('img', { name: /7 residues/ })).toBeVisible();
  await panel(page).getByRole('button', { name: 'All', exact: true }).click();
  // Where helices are, there is always one.
  await pointAt(app, (180 - 63) / 360, (180 + 43) / 360);
  await expect(panel(page).locator('.tip')).toContainText('Allowed');
  await expect(app.status).toContainText('4hhb › chain A ›');
  await page.mouse.down();
  await page.mouse.up();
  await expect(app.log).toContainText(/select sele, 4hhb and chain A and resi \d+/);
  await app.idle();

  const svg = await saved(app, 'SVG');
  expect(svg.name).toBe('4hhb-ramachandran.svg');
  expect(svg.data.toString()).toContain('ψ');
  expect(svg.data.toString()).not.toContain('data-live');
  const png = await saved(app, 'PNG');
  expect(png.data.subarray(1, 4).toString()).toBe('PNG');
  expect(png.data.readUInt32BE(16)).toBe(1392);
});

test('profiles and the contact map light up residues', async ({ app, page }) => {
  await app.open();
  await show(app, 'B-factor and pLDDT');
  await expect(panel(page)).toContainText('24.1 Å²');
  await pointAt(app, 0.5, 0.1);
  await expect(panel(page).locator('.tip')).toContainText('VAL 73, chain A');
  await expect(app.status).toContainText('VAL 73');

  await show(app, 'Contact map');
  await pointAt(app, 0.1, 0.1);
  await expect(panel(page).locator('.tip')).toContainText('0.0 Å');
  await pointAt(app, 0.1, 0.4);
  await page.mouse.down();
  await page.mouse.up();
  await expect(app.log).toContainText(/\) or \(4hhb and chain B/);

  await show(app, 'Surface area');
  await expect(panel(page)).toContainText('24,214 Å²');
  await expect(panel(page)).toContainText('321 of 574');
  await show(app, 'Composition');
  await expect(panel(page)).toContainText('62.0 kDa');
  await show(app, 'Disulfide bonds');
  await expect(panel(page)).toContainText('no disulfide bonds');
});

test('disulfides are listed and shown', async ({ app, page }) => {
  await page.goto('/#/1lyz');
  await app.idle();
  await show(app, 'Disulfide bonds');
  await expect(panel(page).getByRole('row')).toHaveCount(5);
  await panel(page)
    .getByRole('row', { name: /A\/CYS 6 A\/CYS 127/ })
    .click();
  await expect(app.log).toContainText('sele: 12 atoms, 2 residues');
  await panel(page).getByRole('button', { name: 'Show all as sticks' }).click();
  await expect(app.log).toContainText('show sticks, sele');
});

test('interactions are found from the panel, listed, saved and deleted', async ({ app, page }) => {
  await app.open();
  await show(app, 'Interactions');
  await panel(page)
    .getByRole('combobox', { name: 'Of which part' })
    .selectOption('4hhb and chain A');
  await panel(page).getByRole('button', { name: 'Find backbone hydrogen bonds' }).click();
  await app.idle();
  const set = panel(page).getByRole('region', { name: 'backbone01' });
  await expect(set.getByRole('checkbox', { name: /α-helix/ })).toBeChecked();
  const { name, data } = await saved(app, 'Save as CSV');
  expect(name).toBe('4hhb-backbone01.csv');
  expect(data.toString().split('\r\n').length).toBeGreaterThan(100);

  await app.run('set_name backbone01, helices');
  await expect(panel(page).getByRole('region', { name: 'helices' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Delete helices' }).click();
  await expect(panel(page)).toContainText('Nothing has been looked for yet.');
});

test('a close-up dims the rest', async ({ app, page }) => {
  await app.open();
  await app.run('focus resn HEM and chain A');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await expect(app.canvas).toHaveScreenshot('close-up.png');
});
