import type { Page } from '@playwright/test';
import { type App, expect, test } from './app';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Learn' });

async function show(app: App, topic: string) {
  const { page } = app;
  if (!(await panel(page).isVisible())) {
    await page.getByRole('button', { name: 'Learn', exact: true }).click();
  }
  await panel(page).getByRole('combobox', { name: 'Learn about' }).selectOption({ label: topic });
}

/** What UniProt says about the α chain of haemoglobin, cut down to what the panel shows. */
const UNIPROT = {
  primaryAccession: 'P69905',
  uniProtkbId: 'HBA_HUMAN',
  proteinDescription: { recommendedName: { fullName: { value: 'Hemoglobin subunit alpha' } } },
  comments: [
    {
      commentType: 'FUNCTION',
      texts: [{ value: 'Involved in oxygen transport from the lung to the tissues.' }],
    },
  ],
  features: [
    {
      type: 'Binding site',
      location: { start: { value: 88 }, end: { value: 88 } },
      description: '',
      ligand: { name: 'heme b' },
    },
    {
      type: 'Site',
      location: { start: { value: 59 }, end: { value: 59 } },
      description: 'Binds O2',
    },
    {
      type: 'Natural variant',
      location: { start: { value: 142 }, end: { value: 142 } },
      description: 'in Hb Koln',
    },
  ],
};

test('the structure panel says what the entry is and what can be trusted in it', async ({
  app,
  page,
}) => {
  await app.open();
  await show(app, 'About this structure');
  const learn = panel(page);
  await expect(learn).toContainText('deoxyhaemoglobin');
  await expect(learn).toContainText('X-ray');
  await expect(learn).toContainText('1.74 Å');
  await expect(learn).toContainText('7 March 1984');
  await expect(learn).toContainText('Homo sapiens');
  // Entities, with the ligand's full chemical name.
  await expect(learn).toContainText('Hemoglobin subunit alpha');
  await expect(learn).toContainText('Protoporphyrin IX containing Fe');
  // Plain-language notes about the resolution (E13-S2).
  await expect(learn).toContainText('At 1.74 Å, side chains and waters are clear');
  await expect(learn).toContainText('no R-free');

  // A term explains itself, and a click opens the glossary at it (E13-S8).
  const word = learn.getByRole('button', { name: 'Resolution' }).first();
  await word.hover();
  const note = learn.getByRole('tooltip').filter({ visible: true });
  await expect(note).toContainText('Smaller is better');
  await expect(note).toBeInViewport({ ratio: 1 });
  await word.click();
  await expect(learn.getByRole('combobox', { name: 'Learn about' })).toHaveValue('glossary');
  await expect(learn).toContainText('how far apart two features must be');
});

test('a suggestion runs a real command', async ({ app, page }) => {
  await app.open();
  await show(app, 'About this structure');
  await panel(page).getByRole('button', { name: 'See what holds HEM' }).click();
  await app.idle();
  await expect(page.getByRole('complementary', { name: 'Analysis' })).toContainText('HEM');
  await expect(app.log.locator('.log-error')).toHaveCount(0);
});

test('a close-up takes the place of the panel, unless it is being read', async ({ app, page }) => {
  await app.open();
  const analysis = page.getByRole('complementary', { name: 'Analysis' });
  await app.run('learn residue, chain A and resi 87');
  await app.run('focus chain A and resn HEM');
  await expect(app.log).toContainText('focus chain A and resn HEM');
  await app.idle();
  await expect(panel(page)).toBeVisible();
  await expect(analysis).toBeHidden();
  await app.run('learn about');
  await app.run('focus chain B and resn HEM');
  await expect(analysis).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test('the residue card explains what was clicked, and can change it (E13-S3, S10)', async ({
  app,
  page,
}) => {
  await app.open();
  await app.run('learn residue, chain A and resi 87');
  const learn = panel(page);
  await expect(learn).toContainText('Histidine');
  await expect(learn).toContainText('HIS 87, chain A');
  await expect(learn).toContainText('Binding site for residue HEM A 142');
  await expect(learn.getByRole('img', { name: 'Structure of Histidine' })).toBeVisible();
  await expect(learn).toContainText('6.00');

  await learn.getByRole('combobox', { name: 'Amino acid' }).selectOption('TRP');
  await expect(learn.getByRole('combobox', { name: 'Rotamer' })).toContainText('m100');
  await learn.getByRole('button', { name: 'Make it tryptophan' }).click();
  await expect(app.log).toContainText('is now tryptophan');
  await app.idle();
  await expect(learn).toContainText('clash');
  // Undo puts the histidine back.
  await app.run('undo');
  await expect(learn).toContainText('HIS 87, chain A');
  await expect(learn.locator('.learn-clashes')).toHaveCount(0);
});

test('the chart of amino acids selects every one of them (E13-S4)', async ({ app, page }) => {
  await app.open();
  await show(app, 'Amino acids');
  const learn = panel(page);
  await expect(learn).toContainText('Nonpolar, aliphatic');
  await learn.getByRole('button', { name: 'W Trp' }).click();
  await expect(app.log).toContainText('select trp, resn TRP');
  await expect(app.status).toContainText('6 residues');
  await expect(learn).toContainText('The largest side chain');
});

test('the levels of structure change the view and explain it (E13-S5)', async ({ app, page }) => {
  await app.open();
  await show(app, 'Levels of structure');
  const learn = panel(page);
  await expect(learn).toContainText('The primary structure is the order of the amino acids');
  await learn.getByRole('button', { name: 'Secondary', exact: true }).click();
  await expect(app.log).toContainText('util.cbss 4hhb');
  await app.idle();
  await expect(learn).toContainText('hydrogen bonds between backbone');
  await learn.getByRole('button', { name: /^Next/ }).click();
  await expect(app.log).toContainText('color by polarity');
  await app.idle();
});

test('a guided tour plays, scene by scene (E13-S6)', async ({ app, page }) => {
  await app.open();
  await show(app, 'Guided tours');
  const learn = panel(page);
  await expect(learn).toContainText('Carrying oxygen');
  // Only what the fixtures hold can be loaded here.
  await learn.getByRole('button', { name: /^Insulin/ }).click();
  await expect(learn).toContainText('Two short chains');
  // The first scene shows by itself.
  await expect(app.log).toContainText('enable 4INS');
  await app.idle();
  await learn.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(app.log).toContainText('color yellow, 4INS and chain A+B and resn CYS');
  await app.idle();
  await expect(learn).toContainText('Three disulfide bonds do it instead');
});

test('an instructor narrates scenes and a student answers (E13-S7, S13)', async ({ app, page }) => {
  await app.open();
  await app.run('lesson Oxygen binding');
  await app.run('as cartoon; scene overview, store');
  await app.run('narrate overview, The whole molecule, Four chains, each with a heme.');
  await app.run('question overview, text, How many chains does haemoglobin have?');
  await app.run('learn worksheet');
  const learn = panel(page);
  await expect(learn).toContainText('Oxygen binding');
  await expect(learn).toContainText('The whole molecule');
  const answer = learn.getByRole('textbox', { name: 'How many chains does haemoglobin have?' });
  await answer.fill('Four: two α and two β');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    learn.getByRole('button', { name: 'Save my answers' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('oxygen-binding-answers.txt');
});

test('UniProt features are listed and marked on the sequence (E13-S9)', async ({ app, page }) => {
  await page.route('https://rest.uniprot.org/uniprotkb/**', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: UNIPROT }),
  );
  await app.open();
  await app.run('set seq_view, on');
  await show(app, 'Sites and domains');
  const learn = panel(page);
  await expect(learn).toContainText('Hemoglobin subunit alpha');
  await expect(learn).toContainText('oxygen transport');
  await expect(learn).toContainText('Binding sites');
  await learn
    .getByRole('region', { name: 'UniProt P69905' })
    .getByRole('button', { name: 'Mark the sequence' })
    .click();
  await expect(page.locator('.sequence-mark').first()).toBeVisible();
  // Choosing one selects it in the structure.
  await learn
    .getByRole('button', { name: /Binds O2/ })
    .first()
    .click();
  await expect(app.log).toContainText('select site');
  await app.idle();
});

test.describe('the first-run walkthrough', () => {
  test.use({ walkthrough: true });
  test('shows itself once, and can be replayed (E13-S14)', async ({ app, page }) => {
    await app.open();
    const walk = page.getByRole('dialog', { name: 'Getting started' });
    await expect(walk).toContainText('Drag with the left button');
    await walk.getByRole('button', { name: 'Next' }).click();
    await expect(walk).toContainText('Click to select');
    await walk.getByRole('button', { name: 'Close the walkthrough' }).click();
    await expect(walk).toBeHidden();

    // It stays closed, and the Learn panel can start it again.
    await page.reload();
    await app.idle();
    await expect(walk).toBeHidden();
    await app.run('tour');
    await panel(page).getByRole('button', { name: 'Walk me through Heme' }).click();
    await expect(walk).toBeVisible();
  });
});
