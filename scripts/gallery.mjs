// Draw the pictures for the start screen with Heme itself: `pnpm dev`, then `pnpm gallery`.
// Give IDs to draw only those: `pnpm gallery 4hhb 1bna`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const URL_ = process.env.HEME_URL ?? 'http://localhost:5173/';
const SIZE = { width: 640, height: 400 };
/** Drawn a little larger and cropped, because the usual view leaves a wide margin. */
const VIEW = { width: SIZE.width * 1.2, height: SIZE.height * 1.2 };
/** Molecules that show their worst side at first, and how far to drag them round, in pixels. */
const DRAGS = { '1bna': [250, 0], '1lyz': [120, 0] };
const folder = new URL('../public/gallery/', import.meta.url);

const source = await readFile(new URL('../src/ui/gallery.ts', import.meta.url), 'utf8');
const listed = [...source.matchAll(/id: '(\w+)'/g)].map(([, id]) => id);
const ids = process.argv.length > 2 ? process.argv.slice(2) : listed;

await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });

async function draw(id) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  // Only the 3D view, at the shape of a card, and nothing on top of it.
  await page.addInitScript((size) => {
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `.viewport { position: fixed !important; z-index: 9; top: 0; left: 0; width: ${size.width}px; height: ${size.height}px; }
        .viewport > :not(.viewport-host) { display: none !important; }`;
      document.head.append(style);
    });
  }, VIEW);
  await page.goto(`${URL_}#/${id}`);
  await page.waitForFunction(
    () =>
      document.querySelector('.viewport')?.getAttribute('aria-busy') === 'false' &&
      document.querySelector('.status-bar')?.textContent.includes('atoms'),
    null,
    { timeout: 20_000 },
  );
  // With the lens, a picture is averaged from 64 of them, one for each time the screen refreshes.
  await page.waitForTimeout(2500);
  if (DRAGS[id]) {
    const [x, y] = [VIEW.width / 2, VIEW.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + DRAGS[id][0], y + DRAGS[id][1], { steps: 10 });
    await page.mouse.up();
    // Off the molecule, so that nothing is highlighted, and until it stops turning.
    await page.mouse.move(2, 2);
    await page.waitForTimeout(2500);
  }
  const png = await page.screenshot({
    clip: { x: SIZE.width * 0.1, y: SIZE.height * 0.1, ...SIZE },
  });
  const webp = await page.evaluate(
    async (data) => {
      const image = await createImageBitmap(await (await fetch(data)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      canvas.getContext('2d').drawImage(image, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
      return [...new Uint8Array(await blob.arrayBuffer())];
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
  await writeFile(new URL(`${id}.webp`, folder), Uint8Array.from(webp));
  console.log(`${id} ${(webp.length / 1024).toFixed(0)} KB`);
  await page.close();
}

// Three at a time: they share one graphics card.
const queue = [...ids];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await draw(id);
  }),
);
await browser.close();
