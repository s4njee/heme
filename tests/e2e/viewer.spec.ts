import { expect, test } from './app';

test('shows hemoglobin', async ({ app, page }) => {
  await app.open();
  await expect(app.objects).toContainText('4hhb');
  await expect(page.getByText('human deoxyhaemoglobin').first()).toBeVisible();
  await expect(app.status).toContainText('4,779 atoms · 574 residues · 4 chains');
  await expect(page.getByRole('button', { name: 'Cartoon' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(app.log).toContainText('fetch 4hhb');
  await expect(app.canvas).toHaveScreenshot('hemoglobin-cartoon.png');
});

test('buttons log the command that does the same', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'Spheres', exact: true }).click();
  await app.idle();
  await expect(app.log).toContainText('as spheres, polymer');
  await expect(page.getByRole('button', { name: 'Spheres', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(app.canvas).toHaveScreenshot('hemoglobin-spheres.png');
});

test('typed commands change the picture', async ({ app }) => {
  await app.open();
  await app.run('color marine, chain A; color #ffcc00, chain B; hide cartoon, chain C+D');
  await expect(app.canvas).toHaveScreenshot('hemoglobin-commands.png');
  await app.run('count_atoms chain A and name CA');
  await expect(app.log).toContainText('141 atoms');
});

test('mistakes are explained, and later commands still work', async ({ app }) => {
  await app.open();
  await app.run('colr red');
  await expect(app.log).toContainText('Did you mean “color”?');
  await app.run('show sticks, chian A');
  await expect(app.log).toContainText('Did you mean “chain”?');
  await app.run('fetch 9zzz');
  await expect(app.log).toContainText('The PDB has no entry “9ZZZ”');
  await app.run('count_atoms resn HEM');
  await expect(app.log).toContainText('172 atoms');
});

test('selects a binding site by distance', async ({ app }) => {
  await app.open();
  await app.run('count_atoms resn HEM around 4');
  await expect(app.log).toContainText('134 atoms');
  await app.run(
    'hide everything, polymer; show sticks, byres polymer within 4 of (resn HEM and chain A+B)',
  );
  await app.run('count_atoms ss H and name CA');
  await expect(app.log).toContainText('448 atoms');
  await expect(app.canvas).toHaveScreenshot('hemoglobin-binding-site.png');
});

test('pointing at the structure names the residue', async ({ app, page }) => {
  await app.open();
  await app.run('as spheres, resn HEM and chain A; zoom resn HEM and chain A');
  await app.settled();
  const box = (await app.canvas.boundingBox())!;
  await expect(async () => {
    // Wander a little: the exact centre of a heme can be a gap between atoms.
    const wander = () => (Math.random() - 0.5) * 60;
    await page.mouse.move(box.x + box.width / 2 + wander(), box.y + box.height / 2 + wander());
    await expect(app.status).toContainText('4hhb › chain A › HEM 142', {
      timeout: process.env.CI ? 15_000 : 1000,
    });
  }).toPass({ timeout: process.env.CI ? 120_000 : 20_000 });
});

test('a slow graphics card still names what the pointer rests on', async ({ app, page }) => {
  // Mol* asks whether the card has finished reading. On a slow one, it gives up before it has.
  await page.addInitScript(() => {
    WebGL2RenderingContext.prototype.clientWaitSync = () => WebGL2RenderingContext.TIMEOUT_EXPIRED;
  });
  await app.open();
  await app.run('hide everything; show spheres, chain D and resi 120; zoom chain D and resi 120');
  await app.settled();
  await app.canvas.hover();
  await expect(app.status).toContainText('chain D › LYS 120');
  await page.mouse.move(100, 700);
  await expect(app.status).not.toContainText('LYS 120');
});

test('objects can be turned off, on and deleted', async ({ app, page }) => {
  await app.open();
  const row = app.objects.getByRole('button', { name: /^4hhb/ });
  await row.click();
  await expect(app.log).toContainText('disable 4hhb');
  await expect(app.status).toContainText('0 atoms');
  await row.click();
  await expect(app.log).toContainText('enable 4hhb');

  await page.getByRole('button', { name: 'Actions 4hhb' }).click();
  await expect(page.getByRole('menuitem', { name: 'Zoom' })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Classic structures' })).toBeVisible();
});
