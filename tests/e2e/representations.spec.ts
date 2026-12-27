import type { App } from './app';
import { expect, test } from './app';

/** Longer than the camera takes to move. */
const SETTLED = 700;

/** Run a command on an entry, and compare the picture. */
async function look(app: App, command: string, screenshot: string): Promise<void> {
  await app.run(command);
  await app.page.waitForTimeout(SETTLED);
  // The graphics driver can take most of a second for a style's shaders, and the picture stays as it
  // was until then.
  await expect(() =>
    expect(app.canvas).toHaveScreenshot(`${screenshot}.png`, { timeout: 1000 }),
  ).toPass({ timeout: process.env.CI ? 60_000 : 8000 });
}

async function open(app: App, id: string): Promise<void> {
  await app.page.goto(`/#/${id}`);
  await app.idle();
  await expect(app.log).toContainText(/atoms/);
}

test('surfaces: whole, see-through, and part of one', async ({ app }) => {
  await app.open();
  await look(app, 'as surface, polymer; show sticks, organic', 'surface');
  await look(app, 'show cartoon, polymer; set transparency, 0.6', 'surface-transparent');
  await look(
    app,
    'set transparency, 0; hide surface; show surface, chain A',
    'surface-of-one-chain',
  );
});

test('surfaces: mesh, dots and other shapes', async ({ app }) => {
  await open(app, '1crn');
  await look(app, 'as mesh', 'mesh');
  await look(app, 'as dots', 'dots');
  await look(app, 'as surface; set surface_shape, accessible', 'surface-accessible');
  await look(app, 'set surface_shape, gaussian', 'surface-gaussian');
});

test('the page keeps responding while a surface is computed', async ({ app, page }) => {
  await app.open();
  const longest = await page.evaluate(() => {
    const state = { before: performance.now(), longest: 0 };
    (window as unknown as { pace: typeof state }).pace = state;
    setInterval(() => {
      const now = performance.now();
      state.longest = Math.max(state.longest, now - state.before);
      state.before = now;
    }, 5);
    return state.longest;
  });
  expect(longest).toBe(0);
  const started = Date.now();
  await app.run('as surface, polymer');
  const took = Date.now() - started;
  const pace = await page.evaluate(
    () => (window as unknown as { pace: { longest: number } }).pace.longest,
  );
  // On the main thread, all but a little of the time would be one long pause.
  expect(took).toBeGreaterThan(300);
  expect(pace).toBeLessThan(took / 2);
});

test('cartoons: tube, putty, cylinders and see-through', async ({ app }) => {
  await app.open();
  await look(app, 'cartoon putty', 'cartoon-putty');
  await look(app, 'cartoon tube', 'cartoon-tube');
  await look(app, 'cartoon automatic; set cartoon_cylindrical_helices, on', 'cartoon-cylinders');
  await look(
    app,
    'set cartoon_fancy_helices, on; set cartoon_transparency, 0.6; zoom chain A',
    'cartoon-fancy-transparent',
  );
});

test('DNA with rings, blocks, and a stick for each bond', async ({ app }) => {
  await open(app, '1bna');
  await look(app, 'turn x, 90', 'dna-rings');
  await look(app, 'set cartoon_bases, blocks', 'dna-blocks');
  await look(app, 'as ball_and_stick, polymer; zoom resi 1-2+23-24', 'dna-bonds');
  await look(app, 'set valence, off', 'dna-bonds-single');
});

test('ligands: bond orders, ball and stick, lines and waters', async ({ app }) => {
  await app.open();
  await app.run('hide everything; orient organic and chain A');
  await look(app, 'as sticks, organic and chain A', 'heme-sticks');
  await look(app, 'as ball_and_stick, organic and chain A', 'heme-ball-and-stick');
  await look(app, 'as lines, organic and chain A', 'heme-lines');
  await app.run('count_atoms visible');
  await expect(app.log).toContainText('43 atoms');
  await look(app, 'as nb_spheres; reset', 'waters');
  await app.run('count_atoms visible');
  await expect(app.log).toContainText('223 atoms');
});

test('several representations share the same atoms, and hide on their own', async ({ app }) => {
  await app.open();
  await app.run('hide everything; show cartoon, chain A; show sticks, chain A; show dots, chain A');
  await app.run('hide cart, chain A; hide stick, chain A');
  await app.run('count_atoms visible');
  await expect(app.log).toContainText('1,112 atoms');
  await app.run('hide everything, chain A; count_atoms visible');
  await expect(app.log).toContainText('0 atoms');
});

test('a small thing can be followed by a large one, without cutting it open', async ({ app }) => {
  await app.open();
  await app.run('hide everything');
  await app.run('show sticks, organic and chain A');
  await look(app, 'show spheres', 'spheres-after-ligand');
});

test('presets', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'Presets' }).click();
  await page.getByRole('menuitem', { name: 'Ligand sites' }).click();
  await expect(app.log).toContainText('preset ligand_sites');
  await app.idle();
  await look(app, 'zoom resn HEM and chain A', 'preset-ligand-sites');
  for (const name of ['simple', 'pretty', 'publication', 'technical', 'by_domain']) {
    await look(app, `preset ${name}; reset`, `preset-${name.replace('_', '-')}`);
  }
  // The same picture as when the entry was opened.
  await look(app, 'preset default; zoom', 'hemoglobin-cartoon');
});

test('hydrogens carry over to other states', async ({ app, page }) => {
  await open(app, '1d3z');
  await app.run('as sticks, polymer; count_atoms visible');
  await expect(app.log).toContainText('1,231 atoms');
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await page
    .getByRole('region', { name: 'Hydrogens' })
    .getByRole('button', { name: 'Polar' })
    .click();
  await expect(app.log).toContainText('set hydrogens, polar');
  await app.idle();
  await page
    .getByRole('region', { name: 'Hydrogens' })
    .getByRole('button', { name: 'None' })
    .click();
  await app.idle();
  await app.run('set state, 3; count_atoms visible');
  await expect(app.log).toContainText('602 atoms');
  await app.run('set hydrogens, all; count_atoms visible');
  await expect(app.log.getByText('1,231 atoms')).toHaveCount(3);
});

test('alternate locations are flagged, and one can be chosen', async ({ app, page }) => {
  await open(app, '4ins');
  await expect(app.options).toContainText('atoms that were seen in more than one');
  await app.options.getByRole('button', { name: 'Mark' }).click();
  await expect(app.log).toContainText('sele: 87 atoms, 7 residues');
  await app.run('deselect; as sticks, polymer; zoom byres not alt "" and chain B');
  await page.getByRole('combobox', { name: 'Alternate locations' }).selectOption('B');
  await expect(app.log).toContainText('set altloc, B, 4ins');
  await app.idle();
  await app.run('count_atoms visible and alt A');
  await expect(app.log).toContainText('0 atoms');

  // One atom in its second place, large enough to point at.
  await app.run('select one, chain B and resi 21 and name CG and alt B; deselect; hide everything');
  await app.run('show spheres, one; center one; zoom one, 3');
  await page.waitForTimeout(SETTLED);
  const box = (await app.canvas.boundingBox())!;
  await expect(async () => {
    await page.mouse.move(box.x + box.width / 2 + Math.random() * 10, box.y + box.height / 2);
    await expect(app.status).toContainText('GLU 21 › CG › location B of A, B', { timeout: 1000 });
  }).toPass({ timeout: process.env.CI ? 120_000 : 15_000 });
});

test('the Drawing tab changes how things look', async ({ app, page }) => {
  await open(app, '1crn');
  await page.getByRole('button', { name: 'View options', exact: true }).click();
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await expect(page.getByText('No open file lists hydrogens')).toBeVisible();
  await page.getByRole('button', { name: 'Tube', exact: true }).click();
  await expect(app.log).toContainText('cartoon tube');
  await expect(page.getByRole('button', { name: 'Tube', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('slider', { name: 'See-through surface' }).fill('0.5');
  await expect(app.log).toContainText('set transparency, 0.5');
  await page.getByRole('slider', { name: 'Stick radius' }).fill('0.1');
  await expect(app.log).toContainText('set stick_radius, 0.1');
  await page.getByLabel('Double and aromatic bonds').uncheck();
  await expect(app.log).toContainText('set valence, off');
  await page.getByRole('button', { name: 'Smooth' }).click();
  await expect(app.log).toContainText('set surface_shape, gaussian');
  await app.idle();

  // What is opened next looks the same.
  await app.run('fetch 1bna');
  await expect(page.getByRole('button', { name: 'Tube', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
