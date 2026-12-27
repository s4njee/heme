/**
 * Measures the production build: time until a structure is on screen, and frame times while
 * rotating it. Run `pnpm build`, then `pnpm measure`, on a computer that isn't busy.
 *
 *   pnpm measure 4hhb 1bna   measure these entries instead of the usual two
 *   pnpm measure --slow      imitate a processor a quarter as fast (the GPU stays as it is)
 *
 * Structures are read from tests/fixtures, or from the folder named in $STRUCTURES. Others are
 * downloaded from the PDB, and then the download counts towards the time.
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { cpus } from 'node:os';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const DEFAULT_IDS = ['1crn', '4hhb'];
const slow = process.argv.includes('--slow');
const ids = process.argv.slice(2).filter((id) => /^\w{4}$/.test(id));

const server = await preview({ preview: { port: 4175, strictPort: true }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
// Its own server, because Playwright can't hand the browser files of a hundred megabytes.
const files = createServer(serveStructure).listen(0);
const browser = await chromium.launch({
  channel: 'chromium',
  // Without these, no frame can be seen to take less than one refresh of the screen.
  args: ['--disable-frame-rate-limit', '--disable-gpu-vsync'],
});

const results = [];
try {
  for (const id of ids.length ? ids : DEFAULT_IDS) results.push(await measure(id));
} finally {
  await browser.close();
  await server.close();
  files.close();
}
console.log(`${cpus()[0].model}${slow ? ', slowed to a quarter' : ''}, 1280×800 at 2x`);
console.table(results);

async function measure(id) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(180_000);
  await page.addInitScript(countDraws);
  await page.addInitScript(replaceDownloads, `http://localhost:${files.address().port}/${id}`);
  if (slow) {
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.goto(`${url}#/${id}`);
  const status = page.locator('.status-bar span').last();
  await page.waitForFunction(() =>
    /atoms/.test(document.querySelector('.status-bar')?.textContent),
  );
  await page.waitForFunction(() => document.querySelector('.viewport')?.ariaBusy === 'false');
  const onScreen = await page.evaluate(
    () => new Promise((done) => setTimeout(() => done(window.__draws.firstAfterLoad()), 500)),
  );
  await page.waitForTimeout(1000);
  const shell = await page.evaluate(
    () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
  );
  const canvas = page.locator('.viewport-host canvas');
  const before = await canvas.screenshot();
  const frames = await page.evaluate(rotate);
  if (before.equals(await canvas.screenshot())) throw new Error(`${id} didn't rotate`);
  const atoms = (await status.textContent()).split(' atoms')[0];
  await page.close();
  const sorted = frames.toSorted((a, b) => a - b);
  const at = (q) => Number(sorted[Math.floor(q * (sorted.length - 1))].toFixed(1));
  return {
    id,
    atoms,
    'shell (ms)': Math.round(shell),
    'on screen (ms)': Math.round(onScreen),
    frames: frames.length,
    'median frame (ms)': at(0.5),
    '95th percentile (ms)': at(0.95),
  };
}

async function serveStructure(request, response) {
  const id = request.url.slice(1);
  const read = (directory) => readFile(`${directory}/${id}.bcif`).catch(() => null);
  const body = (await read('tests/fixtures')) ?? (await read(process.env.STRUCTURES ?? '.'));
  response.setHeader('access-control-allow-origin', '*');
  if (!body) response.writeHead(302, { location: `https://models.rcsb.org/${id}.bcif` });
  response.end(body);
}

/** Runs before the app: fetch `url` whenever the app downloads from the PDB. */
function replaceDownloads(url) {
  const original = window.fetch;
  window.fetch = (input, init) =>
    original(String(input?.url ?? input).includes('rcsb.org') ? url : input, init);
}

/** Runs before the app: note when frames are drawn. */
function countDraws() {
  const times = [];
  for (const name of [
    'drawArrays',
    'drawElements',
    'drawArraysInstanced',
    'drawElementsInstanced',
  ]) {
    const draw = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...args) {
      const now = performance.now();
      if (now - (times.at(-1) ?? 0) > 1) times.push(now);
      return draw.apply(this, args);
    };
  }
  window.__draws = {
    times,
    /** The first drawing after the app reported the structure as loaded. */
    firstAfterLoad: () => times.find((time) => time >= (window.__loadedAt ?? 0)) ?? times.at(-1),
  };
  const seen = new MutationObserver(() => {
    if (/atoms/.test(document.querySelector('.status-bar')?.textContent)) {
      window.__loadedAt ??= performance.now();
    }
  });
  document.addEventListener('DOMContentLoaded', () =>
    seen.observe(document.body, { childList: true, subtree: true, characterData: true }),
  );
}

/** Drag around the canvas for five seconds. Returns the time between frames that drew something. */
async function rotate() {
  const canvas = document.querySelector('.viewport-host canvas');
  const gl = canvas.getContext('webgl2');
  const box = canvas.getBoundingClientRect();
  const send = (type, x, buttons) => {
    const at = { clientX: box.x + x, clientY: box.y + box.height / 2, bubbles: true };
    const target = type === 'mousedown' ? canvas : window;
    target.dispatchEvent(new MouseEvent(type, { ...at, button: 0, buttons }));
  };
  const frame = () => new Promise(requestAnimationFrame);
  const pixel = new Uint8Array(4);
  const times = [];
  let x = 100;
  send('mousedown', x, 1);
  const end = performance.now() + 5000;
  let last = performance.now();
  while (performance.now() < end) {
    x = 100 + ((x - 100 + 4) % 600);
    send('mousemove', x, 1);
    const before = window.__draws.times.length;
    await frame();
    // Reading a pixel waits for the GPU, so the time includes the drawing itself.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const now = performance.now();
    if (window.__draws.times.length > before) times.push(now - last);
    last = now;
  }
  send('mouseup', x, 0);
  return times;
}
