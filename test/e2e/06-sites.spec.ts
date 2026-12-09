import type { Page } from '@playwright/test';
import { POSITION } from './support/env';
import { expect, test, text } from './support/fixtures';

// Fills the open site form with the (simulated) device position, then saves it.
const placeHere = async (page: Page) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: text('sites.useMyPosition') }).click();
  await expect(dialog.getByLabel(text('sites.latitude'))).toHaveValue(String(POSITION.latitude));
  await expect(dialog.getByLabel(text('sites.longitude'))).toHaveValue(String(POSITION.longitude));
  await dialog.getByRole('button', { name: text('common.save') }).click();
  await expect(dialog).toBeHidden();
};

test('asks for the missing position until every site has one', async ({ page, goto }) => {
  // Only the first camera's site got a position in the wizard.
  await goto('/', { waitUntil: 'hydration' });
  const banner = page.getByText(text('sites.noPosition.title'));
  await expect(banner).toBeVisible();
  await expect(page.getByText(text('sites.noPosition.description', { sites: 'Nichoir' }))).toBeVisible();
  await page.getByRole('link', { name: text('sites.noPosition.action') }).click();
  await expect(page).toHaveURL(/\/settings\/sites$/);

  // A new site, placed from the device.
  await page.getByRole('button', { name: text('common.add') }).click();
  await page.getByRole('dialog').getByLabel(text('settings.sites.fieldName')).fill('Balcony');
  await placeHere(page);
  await expect(page.getByText('Balcony', { exact: true })).toBeVisible();

  // The site left without a position.
  await page.getByRole('button', { name: text('settings.sites.edit', { name: 'Nichoir' }) }).click();
  await placeHere(page);

  await goto('/', { waitUntil: 'hydration' });
  await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();
  await expect(banner).toBeHidden();
});
