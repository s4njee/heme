import type { App } from './app';
import { expect, test } from './app';

/** Longer than the camera takes to move. */
const SETTLED = 700;

/** One heme, large and in the middle, so that there is something to hit. */
async function showHeme(app: App): Promise<{ x: number; y: number }> {
  await app.open();
  await app.run('as spheres, resn HEM and chain A; hide cartoon; center name FE and chain A');
  await app.run('zoom name FE and chain A, 6');
  await app.page.waitForTimeout(SETTLED);
  const box = (await app.canvas.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('a click selects, Shift adds and takes away, and empty space clears', async ({
  app,
  page,
}) => {
  // A ligand would be looked at up close.
  const { x, y } = await showHeme(app);
  await app.run('hide everything; show spheres, chain A and resi 87');
  await app.run('zoom chain A and resi 87');
  await page.waitForTimeout(SETTLED);
  await page.mouse.click(x, y);
  await expect(app.log).toContainText('select sele, 4hhb and chain A and resi 87');
  await expect(app.log).toContainText('sele: 10 atoms, 1 residue, 1 chain');
  await page.mouse.move(5, 5);
  await app.idle();
  await expect(app.canvas).toHaveScreenshot('selected-residue.png');

  await page.waitForTimeout(500); // not a double click
  await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  await page.keyboard.up('Shift');
  await expect(app.log).toContainText('sele: nothing');

  await page.waitForTimeout(500);
  await page.mouse.click(x, y);
  await app.idle();
  const box = (await app.canvas.boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height - 20);
  await expect(app.log).toContainText('deselect');
});

test('the granularity decides what a click selects', async ({ app, page }) => {
  const { x, y } = await showHeme(app);
  await page.getByLabel('Click selects').selectOption('atoms');
  await expect(app.log).toContainText('set mouse_selection_mode, atom');
  await app.idle();
  await page.mouse.click(x, y);
  await expect(app.log).toContainText('sele: 1 atom, 1 residue, 1 chain');
  await page.waitForTimeout(500);
  await app.run('set mouse_selection_mode, chains');
  await page.mouse.click(x, y);
  await expect(app.log).toContainText(/sele: 1,\d+ atoms, \d+ residues, 1 chain/);
});

test('a double click centres, without zooming', async ({ app, page }) => {
  await app.open();
  await app.run('as spheres, all');
  const box = (await app.canvas.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2 - 100, box.y + box.height / 2);
  await expect(app.log).toContainText(/center 4hhb and chain \w and resi \d+/);
});

test('the right mouse button opens a menu for what is under it', async ({ app, page }) => {
  const { x, y } = await showHeme(app);
  await page.mouse.click(x, y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'What was clicked' });
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('HEM 142, chain A');
  await menu.getByRole('menuitemradio', { name: 'Atom' }).click();
  await expect(menu).toContainText(/HEM 142 (FE|[CNO]\w+)/);
  await menu.getByRole('menuitem', { name: 'marine' }).click();
  await expect(menu).toBeHidden();
  await expect(app.log).toContainText(/color marine, 4hhb and chain A and resi 142 and name \w+/);
  await page.mouse.click(x, y, { button: 'right' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('the scene can be turned, cut open and looked at in another way', async ({ app }) => {
  await app.open();
  await app.run('orient; turn y, 90');
  await app.page.waitForTimeout(SETTLED);
  await expect(app.canvas).toHaveScreenshot('hemoglobin-turned.png');
  await app.run('as spheres; clip near, -30');
  await expect(app.canvas).toHaveScreenshot('hemoglobin-cut.png');
  await app.run('show cell; reset; set orthoscopic, on; bg_color white; set axes, on');
  await app.page.waitForTimeout(SETTLED);
  await expect(app.canvas).toHaveScreenshot('hemoglobin-unit-cell.png');
});

test('moves that follow each other add up', async ({ app }) => {
  await app.open();
  await app.run('orient');
  await app.page.waitForTimeout(SETTLED);
  await app.run('turn x, 90; turn y, 50; turn y, -50; move x, 9; move x, -9; turn x, -90');
  await app.page.waitForTimeout(SETTLED);
  const after = await app.canvas.screenshot();
  await app.run('orient');
  await app.page.waitForTimeout(SETTLED);
  expect(await app.canvas.screenshot()).toEqual(after);
});

test('keys turn and zoom, but not while typing', async ({ app, page }) => {
  await app.open();
  await page.waitForTimeout(SETTLED);
  await app.canvas.hover({ position: { x: 5, y: 5 } });
  await page.getByRole('application').focus();
  const picture = () => app.canvas.screenshot();
  const before = await picture();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  const turned = await picture();
  expect(turned).not.toEqual(before);
  await page.keyboard.press('+');
  await page.waitForTimeout(200);
  expect(await picture()).not.toEqual(turned);

  await page.keyboard.press('g');
  await expect(app.log).toContainText('set mouse_selection_mode, chain');
  await page.keyboard.press('r');
  await expect(app.log).toContainText('reset');

  await page.keyboard.press('/');
  const prompt = page.getByRole('textbox', { name: 'Heme>' });
  await expect(prompt).toBeFocused();
  await prompt.fill('');
  await page.keyboard.type('zoom');
  await expect(prompt).toHaveValue('zoom');

  await page.getByRole('application').focus();
  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Mouse and keyboard' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('the view panel changes the scene through commands', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  const panel = page.getByRole('region', { name: 'View options' });
  await panel.getByRole('button', { name: 'Orthographic' }).click();
  await expect(app.log).toContainText('set orthoscopic, on');
  await panel.getByRole('button', { name: 'White', exact: true }).click();
  await expect(app.log).toContainText('bg_color white');
  await panel.getByRole('checkbox', { name: 'Unit cell' }).check();
  await expect(app.log).toContainText('show cell, 4hhb');
  await panel.getByRole('slider', { name: 'Near plane' }).fill('50');
  await expect(app.log).toContainText(/clip near, -\d+/);
  await panel.getByRole('button', { name: 'Rock' }).click();
  await expect(app.log).toContainText('rock on');
  await panel.getByRole('button', { name: 'Still' }).click();
  await expect(app.log).toContainText('rock off');

  await panel.getByRole('tab', { name: 'Mouse' }).click();
  await panel.getByRole('button', { name: 'PyMOL' }).click();
  await expect(panel).toContainText('Middle-drag');
  await app.idle();
  await page.reload();
  await app.idle();
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  await panel.getByRole('tab', { name: 'Mouse' }).click();
  await expect(panel).toContainText('Middle-drag');
});

test('dragging and scrolling follow the mouse mode', async ({ app, page }) => {
  await app.open();
  await page.waitForTimeout(SETTLED);
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  const near = page.getByRole('slider', { name: 'Near plane' });
  const box = (await app.canvas.boundingBox())!;
  const at = { x: box.x + 60, y: box.y + box.height - 60 };
  const before = Number(await near.inputValue());

  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);
  expect(Number(await near.inputValue())).toBeCloseTo(before, 0);
  await app.run('set mouse_mode, pymol');
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 100);
  await expect(async () => {
    expect(Number(await near.inputValue())).not.toBeCloseTo(before, 0);
  }).toPass({ timeout: 5000 });
});

test('a selection keeps its name for later commands', async ({ app }) => {
  await app.open();
  await app.run('select site, byres polymer within 4 of (resn HEM and chain A)');
  await expect(app.log).toContainText(/site: \d+ atoms, \d+ residues, 1 chain/);
  await app.run('deselect; show sticks, site; zoom site');
  await app.run('count_atoms site and name CA');
  await expect(app.log).toContainText('16 atoms');
  await app.run('delete site; count_atoms site');
  await expect(app.log).toContainText('site');
});
