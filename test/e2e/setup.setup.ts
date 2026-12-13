import { ADMIN, CAMERAS, FRIGATE_VERSION, POSITION_KEPT, storageStatePath } from './support/env';
import { expect, test, text } from './support/fixtures';

// First launch, as a new user goes through it: the administrator account, then the wizard (Frigate and the broker,
// the sites of the cameras, the identification model). The session it ends with is used by every other file.
test('creates the administrator and goes through the wizard', async ({ page, goto, target }) => {
  await goto('/', { waitUntil: 'hydration' });
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByText(text('setup.title'))).toBeVisible();

  await page.getByLabel(text('auth.username')).fill(ADMIN.username);
  await page.getByLabel(text('auth.password'), { exact: true }).fill(ADMIN.password);
  await page.getByLabel(text('auth.confirmPassword')).fill(ADMIN.password);
  await page.getByRole('button', { name: text('setup.submit') }).click();

  // Frigate and the broker, prefilled from the environment.
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('button', { name: text('frigate.test'), exact: true }).click();
  await expect(page.getByText(text('frigate.responds', { version: FRIGATE_VERSION }))).toBeVisible();
  await expect(page.getByText(text('frigate.cameras', { list: CAMERAS.join(', ') }))).toBeVisible();
  await page.getByRole('button', { name: text('frigate.testBroker') }).click();
  await expect(page.getByText(text('frigate.connected'))).toBeVisible();
  await page.getByRole('button', { name: text('welcome.continue') }).click();

  // One site per camera. Only the first one gets a position, from the (simulated) device.
  // By the camera's own name: another row can name its site ("Same place as Mangeoire").
  const row = (camera: string) => page.getByRole('listitem').filter({ has: page.getByText(camera, { exact: true }) });
  for (const camera of CAMERAS) await expect(row(camera)).toBeVisible();
  const first = row(CAMERAS[0]);
  await first.getByRole('button', { name: text('sites.useMyPosition') }).click();
  await expect(first.getByLabel(text('sites.latitude'))).toHaveValue(POSITION_KEPT.latitude);
  await expect(first.getByLabel(text('sites.longitude'))).toHaveValue(POSITION_KEPT.longitude);
  await page.getByRole('button', { name: text('welcome.continue') }).click();

  // The model is already there (stub installed by the global setup).
  await expect(page.getByText(text('model.upToDate')).first()).toBeVisible();
  await page.getByRole('link', { name: text('welcome.finish') }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();

  await page.context().storageState({ path: storageStatePath(target) });
});
