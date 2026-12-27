import { type App, expect, test } from './app';

const row = (app: App, name: string) => app.page.getByRole('button', { name, exact: true });
/** The part of a row that turns it on and off. Its name goes on with the details. */
const main = (app: App, name: string) =>
  app.page.locator('.row-main').filter({
    has: app.page.locator('.row-name').getByText(name, { exact: true }),
  });
const count = async (app: App, selection: string, atoms: string) => {
  await app.run(`count_atoms ${selection}`);
  await expect(app.log).toContainText(new RegExp(`count_atoms [^\\n]*\\n*${atoms} atom`));
};

test('every row has the five menus, which write commands', async ({ app, page }) => {
  await app.open();
  await expect(app.objects).toContainText('X-ray 1.74 Å');
  await expect(app.objects).toContainText('4 chains · 574 residues · HEM, PO4');

  await row(app, 'Show 4hhb').click();
  await expect(page.getByRole('menuitem', { name: 'Cartoon' }).first()).toBeFocused();
  await page.getByRole('group', { name: 'Only' }).getByRole('menuitem', { name: 'Sticks' }).click();
  await expect(app.log).toContainText('as sticks, 4hhb');
  await row(app, 'Colour all').click();
  await page.getByRole('menuitem', { name: 'Hydrophobicity' }).click();
  await expect(app.log).toContainText('color by hydrophobicity');
  await row(app, 'Actions 4hhb').click();
  await page.getByRole('menuitem', { name: 'Waters' }).click();
  await expect(app.log).toContainText('Removed 221 atoms');
  await expect(app.status).toContainText('4,558 atoms');
  await row(app, 'Actions all').click();
  await page.getByRole('menuitem', { name: 'Simple' }).click();
  await expect(app.log).toContainText('preset simple');
});

test('chains and ligands are turned off and on by themselves', async ({ app }) => {
  await app.open();
  await row(app, 'Expand 4hhb').click();
  const heme = row(app, '4hhb chain A HEM');
  await expect(heme).toHaveAttribute('aria-pressed', 'true');
  await expect(row(app, '4hhb chain A Water')).toHaveAttribute('aria-pressed', 'false');
  await heme.click();
  await expect(app.log).toContainText('hide everything, 4hhb and chain A and resn HEM');
  await expect(heme).toHaveAttribute('aria-pressed', 'false');

  const chain = row(app, '4hhb Chain B');
  await chain.click();
  await expect(chain).toHaveAttribute('aria-pressed', 'false');
  await count(app, 'visible and chain B', '0');
  await chain.click();
  await expect(app.log).toContainText('show cartoon, 4hhb and chain B and polymer');
  await app.idle();
  // Its protein, heme and phosphate, but not the waters.
  await count(app, 'visible and chain B', '1,167');
});

test('parts become objects that look the same but are on their own', async ({ app, page }) => {
  await app.open();
  await app.run('color red, chain A and resn HEM; show surface, chain D and polymer');
  await app.run('extract heme, chain A and resn HEM; create d, chain D and polymer');
  await expect(app.log).toContainText('heme: 43 atoms');
  await count(app, '4hhb', '4,736');
  await app.run('color yellow, d');
  await app.run('hide everything, 4hhb; label heme, resn+" "+resi; label d, chain');
  await app.run('zoom heme or d');
  await page.waitForTimeout(600); // the camera is still moving
  await expect(app.canvas).toHaveScreenshot('objects-from-parts.png');

  await app.run('create nothing, 4hhb or d');
  await expect(app.log).toContainText('from only one at a time');
  await expect(main(app, 'heme')).toBeVisible();
  await app.run('remove heme');
  await expect(main(app, 'heme')).toBeHidden();
});

test('selections have rows of their own', async ({ app, page }) => {
  await app.open();
  await app.run('select site, byres 4hhb within 4 of (chain A and resn HEM)');
  const selections = page.getByRole('region', { name: 'Selections' });
  await expect(selections).toContainText('193 atoms');
  await main(app, 'site').click();
  await expect(app.log).toContainText('disable site');
  await expect(main(app, 'site')).toHaveAttribute('aria-pressed', 'false');

  await row(app, 'Actions site').click();
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  const field = page.getByRole('textbox', { name: 'New name for site' });
  await expect(field).toBeFocused();
  // The menus next to it stay in view.
  const [menu, sidebar] = await Promise.all([
    row(app, 'Colour site').boundingBox(),
    selections.boundingBox(),
  ]);
  expect(menu!.x + menu!.width).toBeLessThanOrEqual(sidebar!.x + sidebar!.width);
  await field.fill('pocket');
  await field.press('Enter');
  await expect(app.log).toContainText('site is now called pocket');
  await count(app, 'pocket', '193');
  await row(app, 'Actions pocket').click();
  await page.getByRole('menuitem', { name: 'Only the name' }).click();
  await expect(selections).toBeHidden();
  await expect(app.status).toContainText('4,779 atoms');
});

test('objects are grouped and put in order', async ({ app, page }) => {
  await page.goto('/#/1crn,1bna,1lyz');
  await expect(app.objects).toContainText('1lyz');
  await app.idle();
  const order = () =>
    app.objects
      .locator('.panel-row .row-name')
      .allInnerTexts()
      .then((names) => names.join(' '));
  const item = (name: string) => app.objects.locator('.panel-row', { hasText: name });
  await expect.poll(order).toBe('all 1crn 1bna 1lyz');
  await item('1lyz').dragTo(item('1crn'), { targetPosition: { x: 60, y: 4 } });
  await expect(app.log).toContainText('order 1lyz 1crn 1bna');
  await expect.poll(order).toBe('all 1lyz 1crn 1bna');

  await app.run('group proteins, 1crn');
  await expect.poll(order).toBe('all 1lyz proteins 1crn 1bna');
  await item('1lyz').dragTo(item('proteins'), { targetPosition: { x: 60, y: 14 } });
  await expect(app.log).toContainText('group proteins, 1lyz');
  await expect.poll(order).toBe('all proteins 1crn 1lyz 1bna');
  await count(app, 'proteins', '1,429');

  // Turning a group on again leaves out what was off before.
  await main(app, '1crn').click();
  await main(app, 'proteins').click();
  await expect(main(app, '1lyz')).toHaveAttribute('aria-pressed', 'false');
  await main(app, 'proteins').click();
  await expect(main(app, '1lyz')).toHaveAttribute('aria-pressed', 'true');
  await expect(main(app, '1crn')).toHaveAttribute('aria-pressed', 'false');

  await row(app, 'Actions 1lyz').click();
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect.poll(order).toBe('all proteins 1lyz 1crn 1bna');
  await row(app, 'Collapse proteins').click();
  await expect.poll(order).toBe('all proteins 1bna');
  await row(app, 'Actions proteins').click();
  await page.getByRole('menuitem', { name: 'Delete group' }).click();
  await expect.poll(order).toBe('all 1bna');
});

test('states play, and can be seen all at once', async ({ app, page }) => {
  await page.goto('/#/1d3z');
  await expect(app.objects).toContainText('10 states');
  await app.idle();
  const slider = page.getByRole('slider', { name: 'State' });
  await row(app, 'Play the states').click();
  const seen = new Set<string>();
  await expect
    .poll(async () => seen.add(await slider.inputValue()).size, { intervals: [60] })
    .toBeGreaterThan(3);
  await row(app, 'Stop playing').click();
  await app.idle();
  const stopped = await slider.inputValue();
  await page.waitForTimeout(400);
  await expect(slider).toHaveValue(stopped);
  await expect(app.log).not.toContainText('set state');

  await app.run('set state, 1');
  await row(app, 'All').click();
  await expect(app.log).toContainText('set all_states, on, 1d3z');
  await app.run('color by state; hide everything, resi 71-76');
  await page.waitForTimeout(300);
  await expect(app.canvas).toHaveScreenshot('ubiquitin-all-states.png');
  await row(app, 'All 10 at once').click();
  await expect(slider).toHaveValue('1');
});
