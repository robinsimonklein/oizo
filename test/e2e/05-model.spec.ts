import { expect, test, text } from './support/fixtures';

// Two models are installed (stubs from the global setup): the default one, in use, and the light one.
test('uninstalls a model that is not in use', async ({ page, goto }) => {
  await goto('/settings/identification', { waitUntil: 'hydration' });

  // The European models: the world ones have the same tiers.
  const card = (tier: string) =>
    page
      .getByRole('radiogroup')
      .filter({ hasText: text('model.region.europe.description') })
      .locator('label, [data-slot="item"]')
      .filter({ hasText: text(`model.tier.${tier}.name`) });
  const uninstall = text('model.uninstall');

  // The model in use cannot be uninstalled.
  await expect(card('default').getByText(text('model.upToDate'))).toBeVisible();
  await expect(card('default').getByRole('button', { name: uninstall })).toHaveCount(0);

  await card('light').getByRole('button', { name: uninstall }).click();
  const dialog = page.getByRole('dialog', { name: text('model.uninstallTitle') });
  await dialog.getByRole('button', { name: uninstall }).click();
  await expect(page.getByText(text('model.uninstalled'), { exact: true })).toBeVisible();
  await expect(card('light').getByText(text('model.notInstalled'))).toBeVisible();
  await expect(card('light').getByRole('button', { name: text('model.download') })).toBeVisible();

  // The last one left stays.
  await expect(card('default').getByRole('button', { name: uninstall })).toHaveCount(0);
});
