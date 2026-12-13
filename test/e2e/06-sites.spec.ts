import type { Locator } from '@playwright/test';
import { POSITION_KEPT } from './support/env';
import { expect, test, text } from './support/fixtures';

// The coordinates the map, the search or the device filled in.
const expectPlaced = async (dialog: Locator) => {
  await expect(dialog.getByLabel(text('sites.latitude'))).toHaveValue(POSITION_KEPT.latitude);
  await expect(dialog.getByLabel(text('sites.longitude'))).toHaveValue(POSITION_KEPT.longitude);
};

// Places the site of an open dialog with the (simulated) device position, then saves it.
const placeHere = async (dialog: Locator) => {
  await dialog.getByRole('button', { name: text('sites.useMyPosition') }).click();
  await expectPlaced(dialog);
  await dialog.getByRole('button', { name: text('common.save') }).click();
  await expect(dialog).toBeHidden();
};

test('invites to place the sites until every one has a position', async ({ page, goto }) => {
  // Only the first camera's site got a position in the wizard.
  await goto('/', { waitUntil: 'hydration' });
  const banner = page.getByText(text('sites.noPosition.title', { sites: 'Nichoir' }));
  await expect(banner).toBeVisible();

  // Placed right from the dashboard.
  await page.getByRole('button', { name: text('sites.noPosition.action') }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(text('sites.placeModal.title', { site: 'Nichoir' }))).toBeVisible();
  await placeHere(dialog);
  await expect(banner).toBeHidden();

  // A new site in the settings, in the same garden as the others.
  await goto('/settings/sites', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: text('common.add') }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(text('settings.sites.fieldName')).fill('Balcony');
  await form.getByRole('button', { name: text('sites.samePlaceAs', { name: '' }).trim() }).click();
  await expectPlaced(form);
  await form.getByRole('button', { name: text('common.save') }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText('Balcony', { exact: true })).toBeVisible();

  // Its position can be removed, and typed.
  await page.getByRole('button', { name: text('settings.sites.edit', { name: 'Balcony' }) }).click();
  await expectPlaced(form);
  await form.getByRole('button', { name: text('sites.removePosition') }).click();
  await expect(form.getByLabel(text('sites.latitude'))).toHaveValue('');
  await form.getByLabel(text('sites.latitude')).fill(POSITION_KEPT.latitude);
  await form.getByLabel(text('sites.longitude')).fill(POSITION_KEPT.longitude);
  await form.getByRole('button', { name: text('common.save') }).click();
  await expect(form).toBeHidden();

  await goto('/', { waitUntil: 'hydration' });
  await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();
  await expect(banner).toBeHidden();
});
