import { expect, test, text } from './support/fixtures';

const OBSERVER = { username: 'observer', password: 'oizo-e2e-observer' };

test('an observer looks without correcting, and follows its role at once', async ({ page, goto, browser, baseURL }) => {
  // The administrator creates the account.
  await goto('/settings/users', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: text('common.add') }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(text('auth.username')).fill(OBSERVER.username);
  await form.getByLabel(text('auth.password'), { exact: true }).fill(OBSERVER.password);
  await form.getByLabel(text('auth.confirmPassword')).fill(OBSERVER.password);
  await form.getByRole('combobox', { name: text('settings.users.role') }).click();
  await page.getByRole('option', { name: text('roles.observer.label') }).click();
  await form.getByRole('button', { name: text('settings.users.create') }).click();
  const role = page.getByRole('combobox', { name: text('settings.users.roleOf', { name: OBSERVER.username }) });
  await expect(role).toContainText(text('roles.observer.label'));

  // Elsewhere, the observer signs in.
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  await context.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'));
  const theirs = await context.newPage();
  await theirs.goto('/login');
  await theirs.getByLabel(text('auth.username')).fill(OBSERVER.username);
  await theirs.getByLabel(text('auth.password'), { exact: true }).fill(OBSERVER.password);
  await theirs.getByRole('button', { name: text('auth.signIn') }).click();
  await theirs.getByRole('button', { name: text('welcome.continue') }).click();
  await expect(theirs.getByRole('heading', { name: text('today.latest') })).toBeVisible();

  // The visits, without anything to review; the favorites are its own.
  await theirs.goto('/visits/review');
  await expect(theirs).toHaveURL(/\/$/);
  await theirs.goto('/visits');
  await expect(theirs.getByRole('tab', { name: text('visits.filters.starred') })).toBeVisible();
  await expect(theirs.getByRole('tab', { name: text('visits.filters.review') })).toBeHidden();
  await expect(theirs).toHaveURL(/\/visits\/\d+/);
  await theirs.getByRole('button', { name: text('visit.addFavorite') }).click();
  await expect(theirs.getByRole('button', { name: text('visit.removeFavorite') })).toBeVisible();
  await expect(theirs.getByRole('button', { name: text('share.visitTitle') })).toBeVisible();
  await theirs.getByRole('button', { name: text('visit.moreActions') }).click();
  await expect(theirs.getByRole('menuitem', { name: text('visit.saveVideo') })).toBeVisible();
  await expect(theirs.getByRole('menuitem', { name: text('visit.notABird') })).toBeHidden();
  await theirs.keyboard.press('Escape');

  // Not the administrator's favorite.
  const visit = new URL(theirs.url()).pathname;
  await goto(visit, { waitUntil: 'hydration' });
  await expect(page.getByRole('button', { name: text('visit.addFavorite') })).toBeVisible();

  // Made an ornithologist, the open page offers to correct without being loaded again.
  await goto('/settings/users', { waitUntil: 'hydration' });
  await role.click();
  await page.getByRole('option', { name: text('roles.user.label') }).click();
  await expect(role).toContainText(text('roles.user.label'));
  await expect(theirs.getByRole('tab', { name: text('visits.filters.review') })).toBeVisible();

  await context.close();
});
