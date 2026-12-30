import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Locator, type Page, type Route } from '@playwright/test';

export const fixture = (file: string) =>
  readFile(fileURLToPath(new URL(`../fixtures/${file}`, import.meta.url)));

const headers = { 'access-control-allow-origin': '*' };

/** Serve structures from tests/fixtures, so the tests need no network. Others are missing. */
async function serveFixtures(page: Page): Promise<void> {
  await page.route(/(rcsb\.org|alphafold\.ebi\.ac\.uk)/, async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1)!;
    const body = await fixture(file).catch(() => null);
    await route.fulfill(body ? { body, headers } : { status: 404, headers });
  });
  await page.route('https://alphafold.ebi.ac.uk/api/prediction/P01308', (route) => {
    const bcifUrl = 'https://alphafold.ebi.ac.uk/files/AF-P01308-F1-model_v6.bcif';
    return route.fulfill({ headers, json: [{ uniprotDescription: 'Insulin', bcifUrl }] });
  });
  // Any small structure will do for a model.
  await page.route('https://alphafold.ebi.ac.uk/files/AF-P01308-F1-model_v6.bcif', async (route) =>
    route.fulfill({ headers, body: await fixture('1crn.bcif') }),
  );
  await page.route('https://search.rcsb.org/**', (route) =>
    route.request().url().includes('insulin')
      ? route.fulfill({ headers, json: { result_set: [{ identifier: '4INS' }] } })
      : route.fulfill({ headers, status: 204 }),
  );
  await page.route('https://data.rcsb.org/graphql**', (route) => {
    const entry = {
      rcsb_id: '4INS',
      struct: { title: 'The structure of 2Zn pig insulin crystals' },
      exptl: [{ method: 'X-RAY DIFFRACTION' }],
      rcsb_entry_info: { resolution_combined: [1.5] },
      polymer_entities: [{ rcsb_entity_source_organism: [{ ncbi_scientific_name: 'Sus scrofa' }] }],
    };
    return route.fulfill({ headers, json: { data: { entries: [entry] } } });
  });
}

interface Counter {
  drawing: number;
  /** Shaders that are being made. */
  waiting: number;
}

/**
 * Count what the 3D view does with the graphics card: drawing, and waiting for shaders. A fixed
 * wait won't do, because without a GPU the first picture can take seconds.
 */
function countDrawing(): void {
  const COMPLETION_STATUS = 0x91b1;
  const counter = globalThis as unknown as Counter;
  counter.drawing = 0;
  counter.waiting = 0;
  const gl = WebGL2RenderingContext.prototype;
  for (const name of ['drawArraysInstanced', 'drawElementsInstanced', 'drawArrays'] as const) {
    const original = gl[name] as (...args: unknown[]) => void;
    (gl as unknown as Record<string, unknown>)[name] = function (
      this: unknown,
      ...args: unknown[]
    ) {
      counter.drawing++;
      original.apply(this, args);
    };
  }
  const ask = gl.getProgramParameter;
  gl.getProgramParameter = function (program, name) {
    const answer: unknown = ask.call(this, program, name);
    if (name === COMPLETION_STATUS && !answer) counter.drawing++;
    return answer;
  };
  if (!('GPUQueue' in globalThis)) return;
  const { submit } = GPUQueue.prototype;
  GPUQueue.prototype.submit = function (commands) {
    counter.drawing++;
    return submit.call(this, commands);
  };
  const { createRenderPipelineAsync } = GPUDevice.prototype;
  GPUDevice.prototype.createRenderPipelineAsync = async function (pipeline) {
    counter.waiting++;
    try {
      return await createRenderPipelineAsync.call(this, pipeline);
    } finally {
      counter.waiting--;
    }
  };
}

/** Change what the engine starts with, on its way to the browser. */
async function turnOff(route: Route): Promise<void> {
  const response = await route.fetch();
  let body = await response.text();
  for (const name of ['lamp', 'lens']) {
    const usual = new RegExp(`\\b${name}:([\`'"])auto\\1`);
    if (!usual.test(body)) throw new Error(`The engine doesn’t start with ${name} auto.`);
    body = body.replace(usual, `${name}:""`);
  }
  await route.fulfill({ response, body });
}

export interface Options {
  sequence: boolean;
  walkthrough: boolean;
  renderer: 'molstar' | 'heme';
  plain: boolean;
}

export const test = base.extend<Options & { app: App }>({
  /** Whether to start with the sequences on screen. They make the 3D view smaller. */
  sequence: [false, { option: true }],
  /** The first-run walkthrough is off, so that it doesn't sit over what a test clicks. */
  walkthrough: [false, { option: true }],
  /** What draws the 3D view: Mol*'s renderer or our own. */
  renderer: ['molstar', { option: true }],
  /**
   * Whether lamps and the lens are off to begin with. Both renderers share one set of pictures, and
   * Mol* has neither.
   */
  plain: [true, { option: true }],
  app: async ({ page, sequence, walkthrough, renderer, plain }, use) => {
    if (plain) await page.route(/\/assets\/engine-[^/]*\.js$/, turnOff);
    await page.addInitScript(
      ({ shown, walk, renderer }) => {
        localStorage.setItem('heme.renderer', renderer);
        if (!localStorage.getItem('heme.sequence')) {
          localStorage.setItem('heme.sequence', shown ? 'on' : 'off');
        }
        if (!walk) localStorage.setItem('heme.walkthrough', 'done');
      },
      { shown: sequence, walk: walkthrough, renderer },
    );
    await page.addInitScript(countDrawing);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      // The browser itself reports every 404, and tests ask for missing entries on purpose.
      const expected = message.text().includes('Failed to load resource');
      if (message.type() === 'error' && !expected) errors.push(message.text());
    });
    await serveFixtures(page);
    const app = new App(page, renderer);
    await use(app);
    const surprises = errors.filter((error) => !app.expectedErrors.some((e) => e.test(error)));
    expect(surprises, 'errors in the browser console').toEqual([]);
  },
});

export class App {
  readonly view: Locator;
  readonly canvas: Locator;
  readonly objects: Locator;
  readonly log: Locator;
  readonly status: Locator;
  /** The box over the 3D view. Its text looks different on every system. */
  readonly options: Locator;
  /** Messages in the browser console that a test causes on purpose. */
  readonly expectedErrors: RegExp[] = [];

  constructor(
    readonly page: Page,
    readonly renderer: Options['renderer'],
  ) {
    this.view = page.getByRole('region', { name: '3D view' });
    this.canvas = this.view.locator('canvas');
    this.objects = page.getByRole('region', { name: 'Objects' });
    this.log = page.getByRole('region', { name: 'Command line' }).locator('.log');
    this.status = page.locator('.status-bar');
    this.options = page.getByRole('region', { name: /^Options for/ });
  }

  /** Start with hemoglobin on screen. */
  async open(): Promise<void> {
    await this.page.goto('/#/4hhb');
    await this.idle();
    await expect(this.status).toContainText('4,779 atoms');
    expect(await this.drawnBy()).toBe(this.renderer);
  }

  /** Whose picture is on the screen. Without WebGPU, Mol* takes over from our own renderer. */
  drawnBy(): Promise<Options['renderer']> {
    return this.canvas
      .first()
      .evaluate((canvas) =>
        (canvas as HTMLCanvasElement).getContext('webgpu') ? 'heme' : 'molstar',
      );
  }

  /** Wait until no command is running or waiting. */
  async idle(): Promise<void> {
    await expect(this.view).toHaveAttribute('aria-busy', 'false', {
      timeout: process.env.CI ? 90_000 : 20_000,
    });
  }

  /** Wait until the 3D view has been drawn and the camera has arrived. */
  async settled(): Promise<void> {
    await this.page.evaluate(async () => {
      const counter = globalThis as unknown as Counter;
      for (let quiet = 0, last = -1; quiet < 15; quiet++) {
        if (counter.drawing !== last || counter.waiting) quiet = 0;
        last = counter.drawing;
        await new Promise(requestAnimationFrame);
      }
    });
  }

  async run(command: string): Promise<void> {
    const prompt = this.page.getByRole('textbox', { name: 'Heme>' });
    await prompt.fill(command);
    await prompt.press('Enter');
    await expect(this.log).toContainText(command.split(';').at(-1)!.trim());
    await this.idle();
  }
}

export { expect };
