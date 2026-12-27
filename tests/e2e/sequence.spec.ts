import { type App, expect, test } from './app';

test.use({ sequence: true });

const strip = (app: App) => app.page.getByRole('region', { name: 'Sequence', exact: true });
const chain = (app: App, id: string, object = '4hhb') =>
  strip(app).getByRole('group', { name: `Chain ${id} of ${object}`, exact: true });
const residue = (app: App, id: string, number: string, object?: string) =>
  chain(app, id, object).locator(`.sequence-residue[data-number="${number}"]`);

test('clicking and dragging select in 3D', async ({ app, page }) => {
  await app.open();
  await residue(app, 'A', '8').click();
  await expect(app.log).toContainText('select sele, 4hhb and chain A and resi 8');
  await expect(residue(app, 'A', '8')).toHaveClass(/residue-selected/);
  await expect(residue(app, 'A', '9')).not.toHaveClass(/residue-selected/);

  await residue(app, 'A', '20').dragTo(residue(app, 'A', '35'));
  await expect(app.log).toContainText('4hhb and chain A and polymer and resi 20-35');
  await expect(app.log).toContainText('16 residues');
  await expect(residue(app, 'A', '8')).not.toHaveClass(/residue-selected/);

  await residue(app, 'A', '30').click({ modifiers: ['Shift'] });
  await expect(app.log).toContainText('sele and not (4hhb and chain A and resi 30)');
  await expect(app.log).toContainText('15 residues');
  await page.getByRole('button', { name: 'Select chain C' }).click();
  await expect(app.log).toContainText('select sele, 4hhb and chain C');
});

test('a drag goes on past the edge', async ({ app, page }) => {
  await app.open();
  const box = (await residue(app, 'B', '60').boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 9);
  await page.mouse.down();
  await page.mouse.move(1278, box.y + 9, { steps: 3 });
  await expect(residue(app, 'B', '146')).toBeInViewport();
  await page.mouse.up();
  await expect(app.log).toContainText(/chain B and \(?polymer and resi 60-146/);
});

test('hovering and selecting in 3D show in the sequence', async ({ app, page }) => {
  await app.open();
  await residue(app, 'B', '40').hover();
  await expect(app.status).toContainText('4hhb › chain B › ARG 40');
  await page.mouse.move(100, 700);
  await expect(app.status).not.toContainText('ARG 40');

  // Bring one residue to the middle of the view, and point at it.
  await app.run('hide everything; show spheres, chain D and resi 120; zoom chain D and resi 120');
  await page.waitForTimeout(600); // the camera is still moving
  await app.canvas.hover();
  await expect(app.status).toContainText('chain D › LYS 120');
  await expect(chain(app, 'D').locator('.sequence-hover')).toHaveCount(1);
  await expect(chain(app, 'A').locator('.sequence-hover')).toHaveCount(0);
  await expect(residue(app, 'D', '120')).not.toBeInViewport();
  await app.canvas.click();
  await expect(residue(app, 'D', '120')).toHaveClass(/residue-selected/);
  await expect(residue(app, 'D', '120')).toBeInViewport();
});

test('letters take the colours of the 3D view, and list what is turned on', async ({ app }) => {
  await app.open();
  const letter = residue(app, 'A', '10');
  await app.run('color white, resi 10');
  await expect(letter).toHaveCSS('color', 'rgb(255, 255, 255)');
  await app.run('color red, resi 10');
  await expect(letter).toHaveCSS('color', /^rgb\(255, (\d+), \1\)$/);
  await app.run('remove chain A and resi 10');
  await expect(letter).toHaveCount(0);
  await app.run('disable 4hhb');
  await expect(strip(app)).toBeHidden();
  await app.run('fetch 1bna; enable all');
  await expect(residue(app, 'A', '1', '1bna')).toHaveText('C');
  await strip(app).getByRole('button', { name: 'Ala' }).click();
  await expect(residue(app, 'A', '1', '1bna')).toHaveText('DC');
  await expect(residue(app, 'A', '1')).toHaveText('VAL');
  await strip(app).getByRole('button', { name: 'Chains' }).click();
  await expect(chain(app, 'B')).toContainText('146 residues · HEM, PO4');
  await chain(app, 'B').locator('canvas').click();
  await expect(app.log).toContainText('select sele, 4hhb and chain B');
});

test('motifs are found and selected', async ({ app }) => {
  await app.open();
  const field = strip(app).getByRole('textbox', { name: 'Find in the sequence' });
  await field.fill('H[^P');
  await expect(strip(app).getByRole('status')).toHaveText('Not a complete pattern');
  await field.fill('h[^p]{2}h');
  await expect(strip(app).getByRole('status')).toHaveText('2 matches');
  await expect(residue(app, 'B', '143')).toHaveClass(/residue-found/);
  await expect(residue(app, 'B', '143')).toBeInViewport();
  await field.press('Enter');
  await expect(app.log).toContainText('8 residues, 2 chains');
  await field.fill('WWW');
  await expect(strip(app).getByRole('status')).toHaveText('No matches');
});

test('a chain is copied as FASTA', async ({ app, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.open();
  await chain(app, 'A').hover();
  await strip(app).getByRole('button', { name: 'Copy chain A as FASTA' }).click();
  await expect(strip(app).getByRole('button', { name: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^>4hhb_A Hemoglobin subunit alpha\nVLSPADKTNV/);
});

test('it stays away once it is turned off', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'Sequence', exact: true }).click();
  await expect(app.log).toContainText('set seq_view, off');
  await expect(strip(app)).toBeHidden();
  await page.reload();
  await expect(app.status).toContainText('4,779 atoms');
  await expect(strip(app)).toBeHidden();
  await app.run('set seq_view, 1');
  await expect(strip(app)).toBeVisible();
});
