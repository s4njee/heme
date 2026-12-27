import { readFile } from 'node:fs/promises';
import { type App, expect, test } from './app';

const prompt = (app: App) => app.page.getByRole('textbox', { name: 'Heme>' });
const measurement = (app: App, name: string) =>
  app.page
    .getByRole('region', { name: 'Measurements' })
    .locator('.row-main')
    .filter({ hasText: name });

async function saved(app: App, command: string) {
  const [download] = await Promise.all([app.page.waitForEvent('download'), app.run(command)]);
  return {
    name: download.suggestedFilename(),
    text: await readFile(await download.path(), 'utf8'),
  };
}

async function openScript(app: App, name: string, text: string) {
  await app.page.getByRole('tab', { name: 'Script' }).click();
  await app.page
    .getByLabel('Script file')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect(app.page.getByRole('textbox', { name: 'Script' })).toHaveValue(text);
}

test('Tab completes, and the arrows bring lines back after a reload', async ({ app, page }) => {
  await app.open();
  const line = prompt(app);
  await line.fill('color mar');
  await line.press('Tab');
  await expect(line).toHaveValue('color marine');
  await line.fill('set cartoon_t');
  await line.press('Tab');
  const options = page.getByRole('listbox', { name: 'Completions' });
  await expect(options.getByRole('option')).toHaveCount(2);
  await line.press('Tab');
  await line.press('Tab');
  await expect(line).toHaveValue('set cartoon_tube_radius');
  await expect(options.getByRole('option', { selected: true })).toHaveText('cartoon_tube_radius');
  await line.press('Escape');
  await expect(options).toBeHidden();

  await app.run('color marine, chain A');
  await app.run('zoom chain A');
  await page.reload();
  await app.idle();
  await line.fill('unfinished');
  await line.press('ArrowUp');
  await line.press('ArrowUp');
  await expect(line).toHaveValue('color marine, chain A');
  await line.press('ArrowDown');
  await line.press('ArrowDown');
  await expect(line).toHaveValue('unfinished');
});

test('several lines run in order and say where a mistake is', async ({ app }) => {
  await app.open();
  await prompt(app).fill('color marine # all of it\nshow blobs\nhide everything');
  await prompt(app).press('Enter');
  await expect(app.log).toContainText('Line 2: Unknown representation “blobs”');
  await expect(app.log).not.toContainText('hide everything');
  await expect(prompt(app)).toHaveValue('');
});

test('what a button did can be copied, edited and done again', async ({ app, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.open();
  await page.getByRole('button', { name: 'Sticks', exact: true }).click();
  await app.idle();
  const line = app.log.locator('.log-command').last();
  await expect(line).toContainText('as sticks, polymer');
  await line.getByRole('button', { name: 'Copy' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('as sticks, polymer');
  await line.getByRole('button', { name: 'Run again' }).click();
  await expect(app.log.getByText('as sticks, polymer')).toHaveCount(2);
  await app.log.getByText('as sticks, polymer').last().click();
  await expect(prompt(app)).toHaveValue('as sticks, polymer');
  await expect(prompt(app)).toBeFocused();
});

test('undo and redo work from the toolbar, the keyboard and the prompt', async ({ app, page }) => {
  await app.open();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await app.run('remove solvent');
  await expect(app.status).toContainText('4,558 atoms');
  await app.run('color marine; as spheres');
  await page.getByRole('button', { name: 'Undo as spheres' }).click();
  await page.getByRole('button', { name: 'Undo color marine' }).click();
  await page.locator('body').press('ControlOrMeta+z');
  await expect(app.status).toContainText('4,779 atoms');
  await app.idle();
  await page.locator('body').press('ControlOrMeta+Shift+z');
  await expect(app.status).toContainText('4,558 atoms');
  await app.run('redo 2; undo 3');
  // Away from the button and its tooltip.
  await page.mouse.move(5, 5);
  await expect(app.canvas).toHaveScreenshot('hemoglobin-undone.png');
  // Even what was deleted comes back, with its selections.
  await app.run('select site, resn HEM; delete all; undo');
  await expect(app.status).toContainText('4,779 atoms');
  await expect(page.getByRole('region', { name: 'Selections' })).toContainText('site');
});

test('measurements are drawn, listed and turned off', async ({ app, page }) => {
  await app.open();
  await app.run(
    'distance iron, /4hhb//A/87/NE2, /4hhb//A/142/FE; angle /4hhb//A/87/NE2, /4hhb//A/142/FE, /4hhb//A/142/NB; show sticks, chain A and resi 87; zoom chain A and resi 87, 4',
  );
  await expect(app.log).toContainText('iron: 2.14 Å');
  await expect(app.log).toContainText('angle01: 100.3°');
  await expect(measurement(app, 'iron')).toContainText('2.14 Å');
  await page.waitForTimeout(800);
  await expect(app.canvas).toHaveScreenshot('measured-iron.png');
  await measurement(app, 'iron').click();
  await expect(app.log).toContainText('disable iron');
  await expect(measurement(app, 'iron')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Actions for angle01' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(measurement(app, 'angle01')).toHaveCount(0);
  await app.run('delete iron; undo');
  await expect(measurement(app, 'iron')).toHaveAttribute('aria-pressed', 'false');
});

test('structures are laid over each other, split and given hydrogens', async ({ app }) => {
  await app.open();
  await app.run('create beta, chain B; super beta, 4hhb and chain A');
  await expect(app.log).toContainText('so the fold is the same');
  await app.run('rms_cur beta and name CA, beta and name CA');
  await expect(app.log).toContainText('RMSD 0.000 Å');
  await app.run('delete all; fetch 1crn; h_add');
  await expect(app.log).toContainText('Added 315 hydrogens');
  await app.run('fetch 1d3z; split_states 1d3z, 2, 3');
  await expect(app.objects).toContainText('1d3z_0003');
  await app.run('fetch 1lyz; symexp near_, 1lyz, 1lyz, 4');
  await expect(app.objects).toContainText('near_2_554');
});

test('scenes and views bring back how things looked', async ({ app }) => {
  await app.open();
  // The strip of scenes makes the view smaller, so it has to be there from the start.
  const { height } = (await app.canvas.boundingBox())!;
  await app.run('scene start, store; view here, store');
  await expect.poll(async () => (await app.canvas.boundingBox())!.height).toBeLessThan(height);
  await app.page.mouse.move(0, 0);
  await app.page.waitForTimeout(300); // it is drawn again at its new size
  const before = await app.canvas.screenshot();
  await app.run('as spheres; color marine; turn y, 90');
  const style = (name: string) => app.page.getByRole('button', { name, exact: true });
  await expect(style('Spheres')).toHaveAttribute('aria-pressed', 'true');
  await app.run('scene start');
  await expect(style('Cartoon')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await app.canvas.screenshot()).equals(before)).toBe(true);
  await app.run('get_view');
  await expect(app.log).toContainText('set_view (\\');
});

test('a script is shown first, runs to a mistake or past it, and is saved', async ({
  app,
  page,
}) => {
  await app.open();
  const script = '# Figure 1\nas cartoon\nshow blobs\ncolor marine, chain A\n';
  await openScript(app, 'figure.pml', script);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(app.log).toContainText(
    'The script stopped at line 3. 1 command after it didn’t run.',
  );
  await page.getByRole('tab', { name: 'Script' }).click();
  await page.getByText('Go on after mistakes').click();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(app.log).toContainText('Ran 3 commands, of which 1 failed.');
  await app.run('@figure.pml');

  await app.run('remove solvent; undo');
  const { name, text } = await saved(app, 'save session.pml');
  expect(name).toBe('session.pml');
  expect(text).toContain('fetch 4hhb\nas cartoon\n');
  expect(text).not.toContain('blobs');
  expect(text).not.toContain('remove');
  // The script makes the same scene again.
  await app.run('delete all');
  await openScript(app, name, text);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(app.log).toContainText('Ran 5 commands.');
  await app.idle();
  await expect(app.status).toContainText('4,779 atoms');
});

test('atoms, sequences and pictures of any size are saved', async ({ app, page }) => {
  await app.open();
  const pdb = await saved(app, 'save heme.pdb, chain A and resn HEM');
  expect(pdb.text.match(/^HETATM/gm)).toHaveLength(43);
  expect((await saved(app, 'save all.fasta')).text).toContain('>4hhb_A');
  await app.run('ray 320, 240');
  const [download] = await Promise.all([page.waitForEvent('download'), app.run('png small')]);
  const png = await readFile(await download.path());
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 240]);
});
