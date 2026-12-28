import { expect, test, text } from './support/fixtures';

const name = (tier: string) => `${text(`model.tier.${tier}.name`)} (${text('model.region.europe.name')})`;

// Two models are installed (stubs from the global setup): the default one, in use, and the light one.
test('uninstalls a model that is not in use', async ({ page, goto }) => {
  await goto('/settings/identification', { waitUntil: 'hydration' });
  await expect(page.getByText(text('settings.identification.ready'))).toBeVisible();
  await page.getByRole('button', { name: text('settings.identification.modelRow') }).click();

  const panel = page.getByRole('dialog', { name: text('settings.identification.model') });
  const uninstall = (tier: string) =>
    panel.getByRole('button', { name: text('model.uninstallNamed', { name: name(tier) }) });

  // The model in use cannot be uninstalled.
  await expect(panel.getByText(text('model.upToDate'))).toHaveCount(2);
  await expect(uninstall('default')).toHaveCount(0);

  await uninstall('light').click();
  const dialog = page.getByRole('dialog', { name: text('model.uninstallTitle') });
  await dialog.getByRole('button', { name: text('model.uninstall') }).click();
  await expect(page.getByText(text('model.uninstalled'), { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: text('model.downloadNamed', { name: name('light') }) })).toBeVisible();

  // The last one left stays.
  await expect(uninstall('default')).toHaveCount(0);
});

test('keeps the confidence set on the bar', async ({ page, goto }) => {
  await goto('/settings/identification', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: text('settings.identification.advanced') }).click();
  const thumb = page.getByRole('slider').last();
  await expect(thumb).toHaveAttribute('aria-valuenow', '70');
  await thumb.press('ArrowRight');
  await expect(page.getByText(text('settings.saved'), { exact: true })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: text('settings.identification.advanced') }).click();
  await expect(thumb).toHaveAttribute('aria-valuenow', '75');
  await thumb.press('ArrowLeft');
  await expect(thumb).toHaveAttribute('aria-valuenow', '70');
  await expect(page.getByText(text('settings.saved'), { exact: true })).toBeVisible();
});
