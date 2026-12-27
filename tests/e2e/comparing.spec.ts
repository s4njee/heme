import { type App, expect, test } from './app';

const panel = (app: App) => app.page.getByRole('complementary', { name: 'Analysis' });
const result = (app: App) => panel(app).getByRole('region', { name: 'Alignment' });
const strip = (app: App) => app.page.getByRole('region', { name: 'Sequence', exact: true });

test.describe('with the sequences', () => {
  test.use({ sequence: true });

  test('a chain is laid over another from the menu, and their sequences are aligned', async ({
    app,
    page,
  }) => {
    await app.open();
    await page.getByRole('button', { name: 'Actions 4hhb', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Align…' }).click();
    const [mobile, target] = ['What moves', 'What stays'].map((name) =>
      panel(app).getByRole('combobox', { name }),
    );
    await mobile!.selectOption('4hhb and chain B');
    await target!.selectOption('4hhb and chain A');
    await panel(app).getByRole('button', { name: 'Copy and align' }).click();
    await expect(app.log).toContainText('align 4hhb_B, 4hhb and chain A');
    await expect(result(app)).toContainText('4hhb_B on 4hhb');
    await expect(result(app)).toContainText('46%');
    await app.idle();

    await expect(strip(app).getByRole('button', { name: 'Aligned' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const residue = (chain: string, number: string) =>
      strip(app)
        .getByRole('group', { name: chain })
        .locator(`.sequence-residue[data-number="${number}"]`);
    const [alpha, beta] = [residue('Chain A of 4hhb', '14'), residue('Chain B of 4hhb_B', '15')];
    await expect(alpha).toHaveClass(/residue-identical/);
    await expect(beta).toHaveClass(/residue-identical/);
    expect((await alpha.boundingBox())!.x).toBeCloseTo((await beta.boundingBox())!.x, 0);
    await beta.click();
    await expect(app.log).toContainText('select sele, 4hhb_B and chain B and resi 15');
    await app.idle();

    // Without one of the two there is nothing to align.
    await app.run('disable 4hhb_B');
    await expect(strip(app).getByRole('button', { name: 'Aligned' })).toBeHidden();
    await expect(strip(app).getByRole('group', { name: 'Chain C of 4hhb' })).toBeVisible();
  });
});

test('what was aligned can be coloured, saved and undone', async ({ app, page }) => {
  await app.open();
  await app.run('create beta, chain B; super beta, 4hhb and chain A');
  await page.getByRole('button', { name: 'Analysis', exact: true }).click();
  await panel(app)
    .getByRole('combobox', { name: 'Analysis' })
    .selectOption({ label: 'Compare structures' });
  await expect(result(app)).toContainText('TM-score');
  await result(app).getByRole('button', { name: 'Colour by distance' }).click();
  await expect(app.log).toContainText('color by deviation, beta or 4hhb');
  const legend = page.getByRole('complementary', { name: 'What the colours mean' });
  await expect(legend).toContainText('Distance after aligning');
  await app.idle();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    result(app).getByRole('button', { name: 'Save as CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('4hhb-beta-alignment.csv');

  await app.run('set_name beta, other');
  await expect(result(app)).toContainText('other on 4hhb');
  await app.run('undo 3');
  await expect(result(app)).toBeHidden();
  await app.run('redo 3');
  await expect(result(app)).toContainText('other on 4hhb');
  await app.run('delete other');
  await expect(result(app)).toBeHidden();
});

test('atoms that are named are fitted on each other', async ({ app }) => {
  await app.open();
  await app.run('create beta, chain B');
  await app.run(
    'pair_fit beta and name CA and resi 85-95, 4hhb and chain A and name CA and resi 80-90',
  );
  await expect(app.log).toContainText('over 11 atoms');
  await app.run('pair_fit 4hhb and name CA and resi 1-5, 4hhb and name CA and resi 1-5');
  await expect(app.log).toContainText('Make one an object of its own first, with create');
});

test('the states of an ensemble are laid over each other', async ({ app, page }) => {
  await app.open();
  await app.run('delete all; fetch 1d3z');
  await page.getByRole('button', { name: 'Actions 1d3z', exact: true }).click();
  await page.getByRole('menuitem', { name: 'States…' }).click();
  await expect(panel(app)).toContainText('Mean RMSF');
  await expect(panel(app).getByRole('img', { name: 'RMSF along the sequence' })).toBeVisible();

  await app.run('select core, resi 1-70');
  await panel(app)
    .getByRole('combobox', { name: 'Which part to fit' })
    .selectOption({ label: 'Selection core' });
  await panel(app).getByRole('combobox', { name: 'Which state stays' }).selectOption('2');
  await panel(app).getByRole('button', { name: 'Fit the states' }).click();
  await expect(app.log).toContainText('intra_fit 1d3z and core and backbone, 2');
  await expect(app.log).toContainText('Fitted 9 states on state 2');
  await app.idle();
  // Every state is where it was put, also when it is shown on its own or taken out.
  await app.run('split_states 1d3z, 2, 3');
  const core = 'resi 1-70 and name CA';
  await app.run(`rms_cur 1d3z_0002 and ${core}, 1d3z_0003 and ${core}`);
  await app.run(`rms 1d3z_0002 and ${core}, 1d3z_0003 and ${core}`);
  const said = await app.log.innerText();
  const [now, best] = [...said.matchAll(/RMSD (\d\.\d+) Å over 70 atoms/g)].map(([, one]) =>
    Number(one),
  ) as [number, number];
  expect(now).toBeLessThan(best + 0.05);
});
