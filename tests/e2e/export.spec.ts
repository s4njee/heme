import { readFile } from 'node:fs/promises';
import type { Download, Page } from '@playwright/test';
import { type App, expect, fixture, test } from './app';

const strip = (page: Page) => page.getByRole('region', { name: 'Scenes' });
const panel = (page: Page) => page.getByRole('region', { name: 'Export', exact: true });
const openPanel = (page: Page) => page.getByRole('button', { name: 'Export', exact: true }).click();
const link = /^http.*#s=[\w-]+$/;

async function saved(page: Page, work: () => Promise<void>): Promise<[Download, Buffer]> {
  const [download] = await Promise.all([page.waitForEvent('download'), work()]);
  return [download, await readFile(await download.path())];
}

/** Width, height and the colour of the corner of a picture, decoded by the browser. */
function look(page: Page, png: Buffer) {
  return page.evaluate(
    async (data) => {
      const image = await createImageBitmap(await (await fetch(data)).blob());
      const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      pen.drawImage(image, 0, 0);
      const { data: corner } = pen.getImageData(0, 0, 1, 1);
      return { size: [image.width, image.height], corner: [...corner] };
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
}

async function drop(page: Page, name: string, data: Buffer): Promise<void> {
  await page.evaluate(
    ([name, data]) => {
      const bytes = Uint8Array.from(atob(data!), (letter) => letter.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([bytes], name!));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
    },
    [name, data.toString('base64')],
  );
}

/** Close the page, so that opening Heme starts it anew. */
async function leave(app: App): Promise<void> {
  // Nothing can be stored on an empty page, and what the tests do before each says so.
  app.expectedErrors.push(/localStorage/);
  await app.page.goto('about:blank');
}

/** Three scenes that differ in more than the camera. */
async function threeScenes(app: App): Promise<void> {
  await app.run('scene overview, store');
  await app.run('as surface, chain A; orient chain A; scene front, store');
  await app.run('color red; scene red, store');
}

test('scenes can be shown, renamed, moved, updated and deleted', async ({ app, page }) => {
  await app.open();
  await expect(strip(page)).toBeHidden();
  await threeScenes(app);
  const scenes = strip(page).getByRole('listitem');
  const names = () => scenes.locator('.scene-name > span').allTextContents();
  await expect(scenes).toHaveCount(3);
  await expect(scenes.locator('img')).toHaveCount(3);
  await expect(scenes.locator('img').first()).toHaveJSProperty('naturalWidth', 256);

  const overview = strip(page).getByRole('button', { name: 'Scene overview', exact: true });
  await overview.click();
  await app.idle();
  await expect(overview).toHaveAttribute('aria-current', 'true');
  await expect(app.log).toContainText('scene overview');

  const menu = async (scene: string, item: string) => {
    await strip(page)
      .getByRole('button', { name: `Options for scene ${scene}` })
      .click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await menu('red', 'Rename');
  const field = strip(page).getByRole('textbox', { name: 'New name for scene red' });
  await expect(field).toBeFocused();
  await field.fill('all red');
  await field.press('Enter');
  await expect.poll(names).toEqual(['overview', 'front', 'all_red']);
  await menu('all_red', 'Move left');
  await expect.poll(names).toEqual(['overview', 'all_red', 'front']);
  await scenes.nth(2).dragTo(scenes.nth(0));
  await expect.poll(names).toEqual(['front', 'overview', 'all_red']);
  await menu('overview', 'Delete');
  await expect.poll(names).toEqual(['front', 'all_red']);

  const picture = () => scenes.nth(0).locator('img').getAttribute('src');
  const before = await picture();
  await app.run('color yellow');
  await menu('front', 'Update');
  await expect.poll(picture).not.toBe(before);
  await strip(page).getByRole('button', { name: 'Store a scene' }).click();
  await expect.poll(names).toEqual(['front', 'all_red', '001']);
});

test('keys go to scenes and store them', async ({ app, page }) => {
  await app.open();
  await threeScenes(app);
  await page.getByRole('application').focus();
  await page.keyboard.press('F2');
  const current = strip(page).locator('.current');
  await expect(current).toContainText('front');
  await page.keyboard.press('PageDown');
  await expect(current).toContainText('red');
  await page.keyboard.press('PageDown');
  await expect(current).toContainText('overview');
  await app.idle();
  await page.keyboard.press('Shift+F2');
  await expect(current).toContainText('F2');
  await page.keyboard.press('F1');
  await expect(current).toContainText('overview');
  await page.keyboard.press('F2');
  await expect(current).toContainText('F2');
});

test('pictures have the size, background and resolution that was asked for', async ({
  app,
  page,
}) => {
  await app.open();
  const [, plain] = await saved(page, () => app.run('png a.png, 400, 300'));
  expect(await look(page, plain)).toMatchObject({ size: [400, 300], corner: [12, 9, 9, 255] });
  const [, clear] = await saved(page, () => app.run('png a.png, 400, 300, transparent'));
  expect((await look(page, clear)).corner[3]).toBe(0);

  await openPanel(page);
  await panel(page).getByRole('combobox', { name: 'Size' }).selectOption('column');
  // Paper is white.
  await expect(panel(page).getByRole('button', { name: 'White' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await panel(page).getByRole('button', { name: '600 dpi' }).click();
  const save = panel(page).getByRole('button', { name: 'Save PNG' });
  const [download, print] = await saved(page, () => save.click());
  expect(download.suggestedFilename()).toBe('4hhb.png');
  const { size, corner } = await look(page, print);
  expect(size[0]).toBe(2102);
  expect(corner).toEqual([255, 255, 255, 255]);
  // Pixels per metre, in the chunk after the size.
  expect(print.subarray(37, 41).toString()).toBe('pHYs');
  expect(print.readUInt32BE(41)).toBe(23622);
  // The view itself is as it was.
  await expect.poll(() => app.log.innerText()).toContain('png 4hhb.png, 8.9cm');
});

test('a picture, its caption and what to cite can be copied', async ({ app, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.open();
  await openPanel(page);
  await panel(page).getByRole('combobox', { name: 'Size' }).selectOption('slide');
  await panel(page).getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(app.log).toContainText('Copied a picture, 1920 × 1080 pixels.');
  const kinds = () =>
    page.evaluate(async () => (await navigator.clipboard.read()).flatMap(({ types }) => types));
  expect(await kinds()).toEqual(['image/png']);

  const caption = panel(page).getByRole('region', { name: 'Caption' });
  await expect(caption).toContainText('(PDB 4HHB, X-ray, 1.74 Å)');
  await expect(caption).toContainText('The protein is shown as a cartoon coloured by chain');
  await app.run('color red');
  await expect(caption).toContainText('as a cartoon coloured red');
  await caption.getByRole('button', { name: 'Copy text' }).click();
  await expect(caption.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('coloured red');

  await panel(page).getByRole('tab', { name: 'Save & share' }).click();
  await expect(panel(page)).toContainText('Fermi, G., Perutz, M.F.');
  await expect(panel(page)).toContainText('https://doi.org/10.2210/pdb4hhb/pdb');
});

test('each look and light is drawn', async ({ app, page }) => {
  await app.open();
  await openPanel(page);
  await page.addStyleTag({ content: '.export-panel { opacity: 0; }' });
  // On a busy computer, the look before can stay for most of a second.
  const drawn = (picture: string) =>
    expect(() => expect(app.canvas).toHaveScreenshot(picture, { timeout: 2000 })).toPass({
      timeout: 15_000,
    });
  for (const [i, name] of ['Outlined', 'Lines', 'Comic'].entries()) {
    await panel(page).getByRole('button', { name }).click();
    await expect(app.log).toContainText(`set ray_trace_mode, ${i + 1}`);
    await app.idle();
    await drawn(`look-${name.toLowerCase()}.png`);
  }
  await panel(page).getByRole('button', { name: 'Normal' }).click();
  await panel(page).getByRole('checkbox', { name: 'Soft shadows' }).check();
  await panel(page).getByRole('button', { name: 'Glossy' }).click();
  await expect(app.log).toContainText('lighting glossy');
  await app.idle();
  await drawn('look-shadows-glossy.png');
});

test('movies are saved, and can be stopped', async ({ app, page }) => {
  await app.open();
  await threeScenes(app);
  const [, gif] = await saved(page, () => app.run('movie a.gif, scenes, 1, 160, 90, 10'));
  expect(gif.subarray(0, 6).toString()).toBe('GIF89a');
  const [, webm] = await saved(page, () => app.run('movie a.webm, turntable, 1, 160, 90, 10'));
  expect(webm.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  // The browser can play it.
  const length = await page.evaluate(
    (src) =>
      new Promise<number>((resolve, reject) => {
        const video = document.createElement('video');
        video.onloadeddata = () => resolve(video.duration);
        video.onerror = () => reject(new Error(video.error?.message));
        video.src = src;
      }),
    `data:video/webm;base64,${webm.toString('base64')}`,
  );
  expect(length).toBeCloseTo(1, 1);

  await openPanel(page);
  await panel(page).getByRole('tab', { name: 'Movie' }).click();
  await panel(page).getByRole('button', { name: 'WebM' }).click();
  await panel(page).getByRole('button', { name: 'Save movie' }).click();
  await panel(page).getByRole('button', { name: 'Stop' }).click();
  await expect(app.log).toContainText('Stopped. No movie was saved.');
  await expect(panel(page).getByRole('button', { name: 'Save movie' })).toBeEnabled();
});

test('a session file brings everything back, and undo what was there', async ({ app, page }) => {
  await app.open();
  await threeScenes(app);
  await app.run('hide everything, chain B; zoom chain D');
  await page.mouse.move(0, 0);
  await expect(app.canvas).toHaveScreenshot('session.png');
  const [, file] = await saved(page, () => app.run('save mine.heme'));

  await leave(app);
  await page.goto('/#/1crn');
  await app.idle();
  await expect(app.status).toContainText('327 atoms');
  await drop(page, 'mine.heme', file);
  await expect(app.log).toContainText('Opened mine.heme');
  await expect(app.status).toContainText('4,779 atoms');
  await expect(strip(page).getByRole('listitem')).toHaveCount(3);
  await page.mouse.move(0, 0);
  await expect(app.canvas).toHaveScreenshot('session.png');

  await page.getByRole('button', { name: 'Undo open mine.heme' }).click();
  await expect(app.objects).toContainText('1crn');
  await expect(strip(page)).toBeHidden();
  await drop(page, 'broken.heme', file.subarray(0, 50));
  await expect(app.log).toContainText('That isn’t a session that Heme can read.');
  await expect(app.objects).toContainText('1crn');
});

test('sessions of the first version still open', async ({ app, page }) => {
  await page.goto('/');
  await drop(page, 'old.heme', await fixture('session-v1.heme'));
  await expect(app.log).toContainText('Opened old.heme, from 9 commands.');
  await expect(strip(page).getByRole('listitem')).toHaveCount(3);
});

test('a link opens the same view', async ({ app, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.open();
  await threeScenes(app);
  await openPanel(page);
  await panel(page).getByRole('tab', { name: 'Save & share' }).click();
  await panel(page).getByRole('button', { name: 'Copy link' }).click();
  await expect(app.log).toContainText('Copied a link to this view');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(link);
  await openPanel(page);
  await page.mouse.move(0, 0);
  await expect(app.canvas).toHaveScreenshot('link.png');

  await leave(app);
  await page.goto(copied);
  await expect(app.log).toContainText('Opened the link');
  await expect(strip(page).getByRole('listitem')).toHaveCount(3);
  await page.mouse.move(0, 0);
  await expect(app.canvas).toHaveScreenshot('link.png');
});

test('files from the computer go into sessions, but not into links', async ({ app, page }) => {
  await page.goto('/');
  await drop(page, 'my own.bcif', await fixture('1crn.bcif'));
  await expect(app.status).toContainText('327 atoms');
  await app.idle();
  await app.run('color red; share');
  await expect(app.log).toContainText('A link can’t hold files from your computer');
  // It is kept 100 ms after a command, which our own renderer can be quicker than.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(app.status).toContainText('327 atoms');
  await expect(app.log).toContainText('Opened my_own');
});

test('what was open is there after a reload, and offered in a new tab', async ({ app, page }) => {
  await app.open();
  await app.run('color red; as sticks, chain A; scene mine, store');
  await page.mouse.move(0, 0);
  await expect(app.canvas).toHaveScreenshot('kept.png');
  await page.reload();
  await expect(strip(page).getByRole('listitem')).toHaveCount(1);
  await app.idle();
  await page.mouse.move(0, 0);
  await expect(app.canvas).toHaveScreenshot('kept.png');

  await leave(app);
  await page.goto('/');
  await page.getByRole('button', { name: /^Go on with 4hhb/ }).click();
  await expect(strip(page).getByRole('listitem')).toHaveCount(1);
  await app.idle();
  await app.run('reinitialize');
  await expect(page.getByRole('heading', { name: 'Classic structures' })).toBeVisible();
  await expect(strip(page)).toBeHidden();
});
