import { readFile } from 'node:fs/promises';
import { type App, expect, test } from './app';

const row = (app: App, name: string) =>
  app.page
    .getByRole('region', { name: 'Measurements', exact: true })
    .locator('.row-main')
    .filter({ hasText: name });

/** The middle of the 3D view, which is where `center` puts things. */
async function middle(app: App): Promise<[number, number]> {
  const { x, y, width, height } = (await app.canvas.boundingBox())!;
  return [x + width / 2, y + height / 2];
}

async function clickOn(app: App, selection: string, button: 'left' | 'right' = 'left') {
  await app.run(`center ${selection}`);
  // Two quick clicks would be a double click.
  await app.page.waitForTimeout(450);
  await app.page.mouse.click(...(await middle(app)), { button });
}

/** Only a heme and the histidine that holds it. */
async function openHeme(app: App) {
  await app.open();
  await app.run('hide everything');
  await app.run('show sticks, chain A and (resi 87 or resn HEM)');
  await app.run('zoom chain A and (resi 87 or resn HEM)');
}

const NE2 = 'chain A and resi 87 and name NE2';
const FE = 'chain A and resn HEM and name FE';

test('two clicks measure a distance, and three an angle', async ({ app, page }) => {
  await openHeme(app);
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Measure', exact: true });
  await expect(bar).toContainText('Click the first atom of 2.');
  await clickOn(app, NE2);
  await expect(bar).toContainText('HIS 87 NE2. Click the second atom.');
  await clickOn(app, FE);
  await expect(row(app, 'dist01')).toContainText('2.14 Å');

  await bar.getByRole('button', { name: 'Angle' }).click();
  await clickOn(app, 'chain A and resi 87 and name CE1');
  await clickOn(app, NE2);
  await clickOn(app, FE);
  await expect(row(app, 'angle01')).toContainText('122.1°');

  // Rings, and then an atom that isn’t in one.
  await bar.getByRole('button', { name: 'Distance' }).click();
  await bar.getByRole('button', { name: 'Ring centres' }).click();
  await clickOn(app, 'chain A and resi 87 and name CB');
  await expect(bar).toContainText('HIS 87 CB isn’t in a ring. Click the first ring.');
  await clickOn(app, 'chain A and resi 87 and name CG');
  await expect(bar).toContainText('the ring of HIS 87');

  // Escape first forgets the click, and then ends measuring. Clicks select again.
  await page.keyboard.press('Escape');
  await expect(bar).toContainText('Click the first ring of 2.');
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await clickOn(app, NE2);
  await expect(app.log).toContainText('select sele, 4hhb and chain A and resi 87');
});

test('polar contacts and labels from the right-click menu', async ({ app, page }) => {
  await openHeme(app);
  await app.run('show sticks, chain A and resi 45');
  await clickOn(app, FE, 'right');
  await page.getByRole('menuitem', { name: 'Contacts' }).click();
  await app.idle();
  await expect(row(app, 'polar01')).toContainText('2.98 Å');

  await clickOn(app, FE, 'right');
  await page.getByRole('menuitem', { name: 'Your own label' }).fill('"heme "+resi');
  await page.keyboard.press('Enter');
  await expect(app.log).toContainText('1 label');

  // A distance can start from what was clicked.
  await clickOn(app, FE, 'right');
  await page.getByRole('menuitem', { name: 'Measure', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Measure', exact: true })).toContainText(
    'HEM 142 FE. Click the second atom.',
  );
});

test('measurements can be coloured, listed and saved', async ({ app, page }) => {
  await app.open();
  await app.run(`distance iron, ${NE2}, ${FE}`);
  await app.run(`angle bend, chain A and resi 87 and name CE1, ${NE2}, ${FE}`);
  await row(app, 'iron').hover();
  await page.getByRole('button', { name: 'Actions for iron' }).click();
  await page.getByRole('menuitem', { name: 'cyan', exact: true }).click();
  await expect(app.log).toContainText('set dash_color, cyan, iron');
  await row(app, 'iron').hover();
  await page.getByRole('button', { name: 'Actions for iron' }).click();
  await page.getByRole('menuitem', { name: 'Hide the values' }).click();
  await expect(app.log).toContainText('hide labels, iron');

  await page.getByRole('tab', { name: 'Measurements' }).click();
  const table = page.getByRole('region', { name: 'Measured values' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByRole('row').nth(1)).toContainText(
    /iron.*HIS 87 NE2.*HEM 142 FE.*2\.14 Å/,
  );
  await expect(table.getByRole('row').nth(2)).toContainText(/bend.*122\.1°/);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save as CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('measurements.csv');
  const lines = (await readFile(await download.path(), 'utf8')).trim().split(/\r?\n/);
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain('iron');
});

test('labels follow the pointer, and undo brings them back', async ({ app, page }) => {
  await app.open();
  await app.run('hide everything');
  await app.run('show sticks, chain A and resi 87');
  await app.run('label chain A and resi 87 and name CA, resn+resi');
  await app.run('zoom chain A and resi 87');
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await page.getByRole('group', { name: 'Letters of labels' }).getByLabel('#ffff00').click();
  await expect(app.log).toContainText(/set label_color, /);
  await page.getByRole('button', { name: 'Move labels by dragging' }).click();
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  await app.run('center chain A and resi 87 and name CA');
  // The label is in the middle once the camera has arrived.
  await page.waitForTimeout(600);

  const [x, y] = await middle(app);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y - 30, { steps: 4 });
  await page.mouse.move(x + 120, y - 80, { steps: 4 });
  await page.mouse.up();
  await expect(app.log).toContainText(/set label_placement_offset, \[.*\], .*resi 87 and name CA/);
  await app.idle();
  // It can be picked up where it was dropped, and no longer where it was.
  const host = page.locator('.viewport-host');
  const cursorAt = async (left: number, top: number) => {
    await page.mouse.move(left, top);
    return host.evaluate((element) => element.style.cursor);
  };
  expect(await cursorAt(x + 120, y - 80)).toBe('grab');
  expect(await cursorAt(x, y)).toBe('');
  await page.getByRole('button', { name: /^Undo set label_placement_offset/ }).click();
  await app.idle();
  expect(await cursorAt(x, y)).toBe('grab');

  await page.getByRole('button', { name: 'Done' }).click();
  expect(await cursorAt(x, y)).toBe('');
});
