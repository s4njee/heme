import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Locator, type Page } from '@playwright/test';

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

export const test = base.extend<{ app: App; sequence: boolean; walkthrough: boolean }>({
  /** Whether to start with the sequences on screen. They make the 3D view smaller. */
  sequence: [false, { option: true }],
  /** The first-run walkthrough is off, so that it doesn't sit over what a test clicks. */
  walkthrough: [false, { option: true }],
  app: async ({ page, sequence, walkthrough }, use) => {
    await page.addInitScript(
      ({ shown, walk }) => {
        if (!localStorage.getItem('heme.sequence')) {
          localStorage.setItem('heme.sequence', shown ? 'on' : 'off');
        }
        if (!walk) localStorage.setItem('heme.walkthrough', 'done');
      },
      { shown: sequence, walk: walkthrough },
    );
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      // The browser itself reports every 404, and tests ask for missing entries on purpose.
      const expected = message.text().includes('Failed to load resource');
      if (message.type() === 'error' && !expected) errors.push(message.text());
    });
    await serveFixtures(page);
    const app = new App(page);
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

  constructor(readonly page: Page) {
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
  }

  /** Wait until no command is running or waiting. */
  async idle(): Promise<void> {
    await expect(this.view).toHaveAttribute('aria-busy', 'false', {
      timeout: process.env.CI ? 90_000 : 20_000,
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
