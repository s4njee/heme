/**
 * Draws the same scenes with Mol* and with Heme's own renderer, and puts the pictures side by side:
 * Mol*'s, ours, and how much they differ. Run `pnpm build`, then `pnpm compare`.
 *
 *   pnpm compare surface text   only the scenes with these names
 *
 * The pictures go to the folder in $OUT, or to test-results/compare. $HEME_URL can name a server
 * that is running already.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

/** What to type after opening an entry. `point` puts the pointer somewhere, in parts of the view. */
const SCENES = {
  cartoon: { id: '4hhb', type: [] },
  sticks: { id: '1crn', type: ['as sticks'] },
  valence: {
    id: '4hhb',
    type: ['set valence, on', 'as sticks, organic', 'zoom organic and chain A'],
  },
  spheres: { id: '4hhb', type: ['as spheres'] },
  surface: { id: '1crn', type: ['as surface'] },
  clear: { id: '4hhb', type: ['show surface', 'set transparency, 0.6'] },
  glass: { id: '4hhb', type: ['as surface, chain A', 'set transparency, 0.2'] },
  'glass-outline': {
    id: '4hhb',
    type: ['as surface, chain A', 'set transparency, 0.5', 'set ray_trace_mode, 1'],
  },
  mesh: { id: '1crn', type: ['as mesh'] },
  lines: { id: '1crn', type: ['as lines'] },
  dots: { id: '1crn', type: ['as dots'] },
  putty: { id: '4hhb', type: ['cartoon putty'] },
  dna: { id: '1bna', type: [] },
  text: { id: '1crn', type: ['label name CA, resn', 'zoom resi 10-20'] },
  selected: { id: '4hhb', type: ['select chain A and resi 1-40'], point: [0.4, 0.4] },
  orthographic: { id: '4hhb', type: ['set orthoscopic, on', 'set axes, on'] },
  white: { id: '4hhb', type: ['bg_color white'] },
  outline: { id: '4hhb', type: ['set ray_trace_mode, 1'] },
  cartoonish: { id: '4hhb', type: ['set ray_trace_mode, 3'] },
  shadows: { id: '4hhb', type: ['set ray_shadows, on', 'as spheres'] },
  slab: { id: '4hhb', type: ['as spheres', 'clip slab, 20'] },
  measured: { id: '1crn', type: ['distance d1, resi 5 and name CA, resi 40 and name CA'] },
  crystal: { id: '1crn', type: ['show cell', 'symexp near, 1crn, 1crn, 5'] },
  // Enough chains for Mol* to join them into one object.
  chains: { id: '4ug0', type: ['as spheres'] },
  ballsticks: { id: '4ins', type: ['as ball_and_stick'] },
};

const RENDERERS = ['molstar', 'heme'];
const AT_ONCE = 3;
const names = process.argv.slice(2);
const wanted = Object.entries(SCENES).filter(([name]) => !names.length || names.includes(name));
const out = process.env.OUT ?? 'test-results/compare';
await mkdir(out, { recursive: true });

const own = process.env.HEME_URL
  ? null
  : await preview({ preview: { port: 4176, strictPort: true }, logLevel: 'error' });
const url = process.env.HEME_URL ?? own.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chromium' });
const results = [];
try {
  const queue = [...wanted];
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) results.push(await compare(...next));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
} finally {
  await browser.close();
  await own?.close();
}
console.table(results.toSorted((a, b) => b['differs (%)'] - a['differs (%)']));

async function compare(name, scene) {
  const both = await Promise.all(RENDERERS.map((renderer) => draw(scene, renderer)));
  const [pictures, troubles] = [
    both.map((one) => one.picture),
    both.flatMap((one) => one.troubles),
  ];
  const page = await browser.newPage();
  const urls = pictures.map((png) => `data:image/png;base64,${png.toString('base64')}`);
  const { sheet, differs } = await page.evaluate(lay, urls);
  await page.close();
  await writeFile(`${out}/${name}.png`, Buffer.from(sheet.split(',')[1], 'base64'));
  for (const trouble of new Set(troubles)) console.log(`${name}: ${trouble.slice(0, 300)}`);
  return { name, 'differs (%)': Number(differs.toFixed(2)), troubles: troubles.length };
}

async function draw({ id, type, point }, renderer) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  const page = await context.newPage();
  const troubles = [];
  page.on('pageerror', (error) => troubles.push(`${renderer}: ${error.message}`));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type()))
      troubles.push(`${renderer}: ${message.text()}`);
  });
  await page.addInitScript((name) => {
    localStorage.setItem('heme.renderer', name);
    localStorage.setItem('heme.sequence', 'off');
  }, renderer);
  await page.route(/rcsb\.org/, async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1).toLowerCase();
    const body = await readFile(`tests/fixtures/${file}`).catch(() => null);
    const headers = { 'access-control-allow-origin': '*' };
    return body ? route.fulfill({ body, headers }) : route.continue();
  });
  await page.goto(`${url}#/${id}`);
  const view = page.locator('.viewport');
  const idle = async () => {
    await page.waitForFunction(() => document.querySelector('.viewport')?.ariaBusy === 'false');
  };
  await page.waitForFunction(() =>
    /atoms/.test(document.querySelector('.status-bar')?.textContent),
  );
  await idle();
  const prompt = page.getByRole('textbox', { name: 'Heme>' });
  for (const command of type) {
    await prompt.fill(command);
    await prompt.press('Enter');
    await page.waitForTimeout(100);
    await idle();
  }
  const canvas = view.locator('canvas');
  const { width, height } = await canvas.boundingBox();
  if (point) await canvas.hover({ position: { x: point[0] * width, y: point[1] * height } });
  // The camera takes its time, and both go on smoothing the picture for a while.
  await page.waitForTimeout(2500);
  const log = await page
    .locator('.log')
    .innerText()
    .catch(() => '');
  if (/doesn’t|can’t|unknown|no such/i.test(log))
    troubles.push(`${renderer} log: ${log.slice(-200)}`);
  const picture = await canvas.screenshot({
    style: '.viewport > :not(.viewport-host) { opacity: 0 }',
  });
  const used = await page.evaluate(() => {
    const made = document.querySelector('.viewport-host canvas');
    return made?.getContext('webgpu') ? 'heme' : 'molstar';
  });
  if (used !== renderer) troubles.push(`asked for ${renderer}, but ${used} drew it`);
  await context.close();
  return { picture, troubles };
}

/** Runs in the page: both pictures and their difference in a row. */
async function lay(urls) {
  const images = await Promise.all(
    urls.map(async (url) => createImageBitmap(await (await fetch(url)).blob())),
  );
  const [{ width, height }] = images;
  const sheet = Object.assign(document.createElement('canvas'), { width: width * 3, height });
  const context = sheet.getContext('2d', { willReadFrequently: true });
  images.forEach((image, i) => context.drawImage(image, i * width, 0));
  const [a, b] = [0, 1].map((i) => context.getImageData(i * width, 0, width, height));
  const difference = context.createImageData(width, height);
  let differs = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let most = 0;
    for (let c = 0; c < 3; c++) {
      const by = Math.abs(a.data[i + c] - b.data[i + c]);
      difference.data[i + c] = Math.min(255, by * 3);
      most = Math.max(most, by);
    }
    difference.data[i + 3] = 255;
    if (most > 40) differs++;
  }
  context.putImageData(difference, 2 * width, 0);
  return { sheet: sheet.toDataURL('image/png'), differs: (differs / (width * height)) * 100 };
}
