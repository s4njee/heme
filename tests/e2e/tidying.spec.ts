import { expect, test } from './app';

test('molecules can be removed from their rows', async ({ app, page }) => {
  await app.open();
  await app.run('fetch 1crn');
  const remove = (name: string) => page.getByRole('button', { name, exact: true });
  await remove('Remove 1crn').click();
  await expect(app.log).toContainText('delete 1crn');
  await expect(remove('Remove 1crn')).toHaveCount(0);
  await expect(remove('Remove 4hhb')).toBeVisible();
  await remove('Remove everything').click();
  await expect(app.objects).toContainText('Nothing loaded yet');
  await app.run('undo');
  await expect(remove('Remove 4hhb')).toBeVisible();
});

test.describe('with the sequences on screen', () => {
  test.use({ sequence: true });

  test('panels can be closed and opened again', async ({ app, page }) => {
    await app.open();
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const sequence = page.getByRole('region', { name: 'Sequence' });
    await expect(sequence).toBeVisible();
    await button('Close sequence').click();
    await expect(sequence).toHaveCount(0);
    await button('Sequence').click();
    await expect(sequence).toBeVisible();

    await button('Close command line').click();
    await expect(app.log).toHaveCount(0);
    await button('Command line').click();
    await expect(app.log).toBeVisible();

    await button('View options').click();
    await button('Close view options').click();
    await expect(button('Close view options')).toHaveCount(0);
    await button('Export').click();
    await button('Close export').click();
    await expect(button('Close export')).toHaveCount(0);

    await app.run('fetch 4ins');
    await button('Close options for 4ins').click();
    await expect(page.getByRole('combobox', { name: 'Assembly' })).toHaveCount(0);
    await button('Show options for 4ins').click();
    await expect(page.getByRole('combobox', { name: 'Assembly' })).toBeVisible();
  });
});

test('the view can be reset, and Heme starts over', async ({ app, page }) => {
  await app.open();
  const reset = page.getByRole('button', { name: 'Reset view' });
  await app.run('zoom resn HEM and chain A');
  await reset.click();
  await expect(app.log).toContainText(/(reset|orient)/);

  await page.getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: 'Heme', exact: true }).click();
  await expect(app.objects).toContainText('Nothing loaded yet');
  await expect(page.getByText('Classic structures')).toBeVisible();
  await expect(reset).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe('');
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(app.objects).toContainText('4hhb');
});
