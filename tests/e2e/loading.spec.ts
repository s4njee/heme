import { gzipSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { expect, fixture, test } from './app';

const search = (page: Page) => page.getByRole('textbox', { name: 'Find a structure' });
const found = (page: Page) => page.getByRole('list', { name: 'Structures found' });

/** Drop files on the window, as when dragging them from a folder. */
async function drop(page: Page, files: { name: string; data: Buffer }[]) {
  const transfer = await page.evaluateHandle(
    (items) => {
      const dropped = new DataTransfer();
      for (const { name, data } of items) {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        dropped.items.add(new File([bytes], name));
      }
      return dropped;
    },
    files.map(({ name, data }) => ({ name, data: data.toString('base64') })),
  );
  await page.dispatchEvent('main', 'dragenter', { dataTransfer: transfer });
  await expect(page.getByText('Drop to open')).toBeVisible();
  await page.dispatchEvent('main', 'drop', { dataTransfer: transfer });
  await expect(page.getByText('Drop to open')).toBeHidden();
}

test('starts with a gallery, and remembers what was opened', async ({ app, page }) => {
  await page.goto('/');
  await expect(search(page)).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Opened recently' })).toBeHidden();
  const card = page.getByRole('button', { name: 'DNA A twelve-base-pair' });
  await expect(card.locator('img')).toHaveJSProperty('naturalWidth', 640);
  await card.click();
  await expect(app.objects).toContainText('1bna');
  await app.idle();
  await expect(app.canvas).toHaveScreenshot('dna-cartoon.png');

  // A reload would go on where it was.
  app.expectedErrors.push(/localStorage/);
  await page.goto('about:blank');
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Go on with 1bna/ })).toBeVisible();
  await page.getByRole('button', { name: /B-DNA dodecamer.*1BNA/ }).click();
  await expect(app.objects).toContainText('1bna');
});

test('finds structures by name, with the keyboard alone', async ({ app, page }) => {
  await page.goto('/');
  await page.keyboard.type('insulin');
  await expect(found(page)).toContainText('4INS · X-ray, 1.5 Å · Sus scrofa');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(app.objects).toContainText('4ins');
});

test('opens IDs from the dialog, next to what is loaded', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'Open structure' }).click();
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('nothing like this');
  await expect(found(page)).toContainText('Nothing in the PDB matches');
  await search(page).fill('1BNA');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(app.objects).toContainText('1bna');
  await expect(app.objects).toContainText('4hhb');

  await page.getByRole('button', { name: 'Open structure' }).click();
  await expect(search(page)).toHaveValue('');
  await search(page).fill('atp');
  await page.getByRole('button', { name: 'Ligand ATP' }).click();
  await expect(app.objects).toContainText('ATP');
  await app.run('count_atoms ATP');
  await expect(app.log).toContainText('47 atoms');
});

test('opens AlphaFold models', async ({ app, page }) => {
  await page.goto('/');
  await search(page).fill('P01308');
  await page.getByRole('button', { name: 'AlphaFold model of P01308' }).click();
  await expect(app.objects).toContainText('P01308');
  await expect(page.locator('.toolbar')).toContainText('Insulin, predicted by AlphaFold');
});

test('opens files, compressed or not, without replacing others', async ({ app, page }) => {
  await page.goto('/');
  const crambin = await fixture('1crn.bcif');
  const pdb = [
    'TITLE     TWO WATERS AND',
    'TITLE    2 AN ALANINE',
    'ATOM      1  N   ALA A   1      11.104   6.134  -6.504  1.00  0.00           N',
    'ATOM      2  CA  ALA A   1      11.639   6.071  -5.147  1.00  0.00           C',
    'ATOM      3  C   ALA A   1      10.540   5.900  -4.100  1.00  0.00           C',
    'END',
  ].join('\n');
  await page
    .getByLabel('Structure files')
    .first()
    .setInputFiles([
      { name: 'my model.pdb', mimeType: '', buffer: Buffer.from(pdb) },
      { name: 'crambin.bcif.gz', mimeType: '', buffer: gzipSync(crambin) },
    ]);
  await expect(app.log).toContainText('Two waters and an alanine: 3 atoms, 1 chain');
  await expect(app.log).toContainText('load crambin.bcif.gz');
  await app.idle();
  await expect(app.objects).toContainText('my_model');

  // Mol* reports the broken file to the console as well.
  app.expectedErrors.push(/reading 'entry'/);
  await drop(page, [
    { name: 'crambin.bcif', data: await fixture('1bna.bcif') },
    { name: 'notes.txt', data: Buffer.from('hello') },
    { name: 'broken.pdb', data: Buffer.from('<html>not found</html>') },
  ]);
  await expect(app.log).toContainText('Heme couldn’t read “broken”');
  await expect(app.log).toContainText('Heme can’t open “notes.txt”');
  await app.idle();
  await expect(app.objects).toContainText('crambin_2');
  await expect(app.objects.getByRole('listitem')).toHaveCount(4); // with “all”
});

test('links open entries', async ({ app, page }) => {
  await page.goto('/?pdb=1crn');
  await expect(app.objects).toContainText('1crn');
  await page.evaluate(() => (window.location.hash = '#/1bna,ATP'));
  await expect(app.objects).toContainText('ATP');
  await expect(app.objects).toContainText('1bna');
});

test('failures say what to try, even with the log closed', async ({ app, page }) => {
  await page.goto('/#/9zzz');
  await expect(app.log).toContainText('Check the ID, or search by name');
  await expect(search(page)).toBeVisible();
  await page.getByRole('button', { name: 'Command line', exact: true }).click();
  await expect(app.log).toBeHidden();
  await page.route(/rcsb\.org/, (route) => route.abort());
  await page.getByRole('button', { name: 'Hemoglobin' }).click();
  await expect(app.log).toContainText('Couldn’t reach the PDB to download “4HHB”');
});

test('says how much has been downloaded', async ({ app, page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    // A download that stops halfway until it is told to go on.
    const { fetch } = window;
    window.fetch = async (...args) => {
      const data = new Uint8Array(await (await fetch(...args)).arrayBuffer());
      const wait = new Promise((go) => window.addEventListener('go', go, { once: true }));
      return new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(data.slice(0, 200_000));
            await wait;
            controller.enqueue(data.slice(200_000));
            controller.close();
          },
        }),
      );
    };
  });
  await page.getByRole('button', { name: 'Hemoglobin' }).click();
  await expect(app.view.getByRole('status')).toContainText('Downloading 4HHB… 0.2 MB');
  await page.evaluate(() => window.dispatchEvent(new Event('go')));
  await expect(app.objects).toContainText('4hhb');
});

test('steps through the states of an NMR ensemble', async ({ app, page }) => {
  await page.goto('/#/1d3z');
  await expect(app.objects).toContainText('10 states');
  await app.run('color red, resi 48; show spheres, resi 48');
  const slider = page.getByRole('slider', { name: 'State' });
  await page.getByRole('button', { name: 'Previous state' }).click();
  await expect(app.log).toContainText('set state, 10, 1d3z');
  await expect(slider).toHaveValue('10');
  await slider.fill('4');
  await expect(page.getByText('4 of 10')).toBeVisible();
  await app.run('count_atoms visible and resi 48');
  await expect(app.log).toContainText('22 atoms');
  await expect(app.canvas).toHaveScreenshot('ubiquitin-state-4.png');
});

test('builds biological assemblies', async ({ app, page }) => {
  await page.goto('/#/4ins');
  const menu = page.getByRole('combobox', { name: 'Assembly' });
  await expect(menu).toHaveValue('off');
  await expect(app.view).toContainText('the part of the crystal that the file lists');
  await menu.selectOption('3');
  await app.idle();
  await expect(app.log).toContainText('set assembly, 3, 4ins');
  await expect(menu).toHaveValue('3');
  await expect(app.view).toContainText('thought to work in the cell: 12 chains');
  await page.waitForTimeout(600); // the camera is still moving
  await expect(app.canvas).toHaveScreenshot('insulin-hexamer.png', { mask: [app.options] });
  await menu.selectOption('off');
  await expect(app.objects).toContainText('4 chains');
});
