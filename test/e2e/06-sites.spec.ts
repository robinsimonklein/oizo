import type { Locator } from '@playwright/test';
import type { Site } from '../../shared/utils/site';
import { POSITION_KEPT } from './support/env';
import { expect, test, text } from './support/fixtures';

// The coordinates the map, the search or the device filled in.
const expectPlaced = async (dialog: Locator) => {
  await expect(dialog.getByLabel(text('sites.latitude'))).toHaveValue(POSITION_KEPT.latitude);
  await expect(dialog.getByLabel(text('sites.longitude'))).toHaveValue(POSITION_KEPT.longitude);
};

// Places the site of an open dialog with the (simulated) device position, then saves it.
const placeHere = async (dialog: Locator) => {
  await dialog.getByRole('button', { name: text('sites.typeCoordinates') }).click();
  await dialog.getByRole('button', { name: text('sites.useMyPosition') }).click();
  await expectPlaced(dialog);
  await dialog.getByRole('button', { name: text('common.save') }).click();
  await expect(dialog).toBeHidden();
};

test('invites to place the sites until every one has a position', async ({ page, goto }) => {
  // Only the first camera's site got a position in the wizard.
  await goto('/stats', { waitUntil: 'hydration' });
  const banner = page.getByText(text('sites.noPosition.title', { sites: 'Nichoir' }));
  await expect(banner).toBeVisible();

  // On the home page, it is offered for the site whose weather is followed only, where that weather would be: in a card
  // on a wide screen, in a line on a narrower one.
  const invitation = page.locator('[data-place-site]');
  const sites = (await (await page.request.get('/api/sites')).json()) as Site[];
  const select = async (site: Site) => {
    await page.context().addCookies([{ name: 'oizo-site', value: String(site.id), url: page.url() }]);
    await goto('/', { waitUntil: 'hydration' });
  };
  await select(sites.find(({ latitude }) => latitude !== null)!);
  await expect(page.getByRole('region', { name: text('weather.title') })).toBeVisible();
  await expect(invitation).toHaveCount(0);
  await select(sites.find(({ name }) => name === 'Nichoir')!);
  await expect(invitation).toContainText(text('sites.invite.description'));
  await expect(invitation).toContainText('Nichoir');
  await page.setViewportSize({ width: 393, height: 852 });
  await expect(invitation).toContainText(text('sites.invite.hint'));

  // Placed right from there, its weather takes the place of the invitation.
  await invitation.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(text('sites.placeModal.title', { site: 'Nichoir' }))).toBeVisible();
  await placeHere(dialog);
  await expect(page.locator('[data-weather-strip]')).toBeVisible();
  await expect(invitation).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.context().clearCookies({ name: 'oizo-site' });
  await goto('/stats', { waitUntil: 'hydration' });
  await expect(page.getByRole('heading', { name: text('nav.stats') })).toBeVisible();
  await expect(banner).toBeHidden();

  // A new site in the settings, in the same garden as the others: every camera has its site, so it has none.
  await goto('/settings', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: text('settings.sites.add') }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel(text('settings.sites.fieldName')).fill('Balcony');
  await panel.getByRole('button', { name: text('common.add') }).click();
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/sites\/\d+$/);
  await expect(page.getByRole('link', { name: 'Balcony' })).toBeVisible();

  // Its position can be removed, and typed.
  const location = page.getByRole('button', { name: text('settings.sites.position') });
  await expect(location).toContainText(text('settings.sites.placed'));
  await location.click();
  await panel.getByRole('button', { name: text('sites.typeCoordinates') }).click();
  await expectPlaced(panel);
  await panel.getByRole('button', { name: text('sites.removePosition') }).click();
  await expect(panel.getByLabel(text('sites.latitude'))).toHaveValue('');
  await panel.getByRole('button', { name: text('common.save') }).click();
  await expect(panel).toBeHidden();
  await expect(location).toContainText(text('settings.sites.notPlaced'));
  await location.click();
  await panel.getByRole('button', { name: text('sites.typeCoordinates') }).click();
  await panel.getByLabel(text('sites.latitude')).fill(POSITION_KEPT.latitude);
  // Half a position is not one.
  await expect(panel.getByRole('button', { name: text('common.save') })).toBeDisabled();
  await panel.getByLabel(text('sites.longitude')).fill(POSITION_KEPT.longitude);
  await panel.getByRole('button', { name: text('common.save') }).click();
  await expect(panel).toBeHidden();

  // Each setting is saved on its own, and leaves the others as they are.
  await page.getByRole('switch', { name: text('settings.sites.nightPause') }).click();
  await page.getByRole('button', { name: text('settings.sites.fieldName') }).click();
  await panel.getByRole('textbox').fill('Terrace');
  await panel.getByRole('button', { name: text('common.save') }).click();
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Terrace' })).toBeVisible();
  await expect(location).toContainText(text('settings.sites.placed'));
  await expect(page.getByRole('switch', { name: text('settings.sites.nightPause') })).toBeChecked();

  // Without a visit or a camera, it can be deleted.
  await page.getByRole('button', { name: text('settings.sites.actionsOf', { name: 'Terrace' }) }).click();
  await page.getByRole('menuitem', { name: text('common.delete') }).click();
  await panel.getByRole('button', { name: text('common.delete') }).click();
  await expect(page.getByRole('link', { name: 'Terrace' })).toHaveCount(0);

  await goto('/', { waitUntil: 'hydration' });
  await expect(page.getByRole('region', { name: text('today.now') })).toBeVisible();

  // Placed, it has its weather: all of it next to the day on a wide screen, where its page leads back here.
  const weather = page.getByRole('region', { name: text('weather.title') });
  await expect(weather).toBeVisible();
  await expect(page.locator('[data-weather-strip]')).toHaveCount(0);
  await goto('/weather', { waitUntil: 'commit' });
  await expect(page).toHaveURL(/\/$/);
  await expect(weather).toBeVisible();

  // On a narrower one, a line that leads to a page and back, or home once there is room.
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(weather).toHaveCount(0);
  await page.locator('[data-weather-strip]').click();
  await expect(page).toHaveURL(/\/weather$/);
  await page.getByRole('link', { name: text('common.back') }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.locator('[data-weather-strip]').click();
  await expect(page).toHaveURL(/\/weather$/);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page).toHaveURL(/\/$/);
  await expect(weather).toBeVisible();
});
