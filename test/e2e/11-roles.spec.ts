import { choosePassword, createLink } from './support/account-links';
import { expect, test, text } from './support/fixtures';

const OBSERVER = { username: 'observer', password: 'oizo-e2e-observer' };

test('an observer looks without correcting, and follows its role at once', async ({ page, goto, browser, baseURL }) => {
  // The administrator invites them: an observer, unless another role is picked.
  await goto('/settings/users', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: text('settings.users.invite') }).click();
  await expect(page.getByRole('radio', { name: text('roles.observer.label') })).toBeChecked();
  const invitation = await createLink(page);

  // Elsewhere, the observer creates their account.
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  await context.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'));
  const theirs = await context.newPage();
  await theirs.goto(invitation);
  await expect(theirs.getByText(text('roles.observer.description'))).toBeVisible();
  await theirs.getByLabel(text('auth.username')).fill(OBSERVER.username);
  await choosePassword(theirs, OBSERVER.password);
  await theirs.getByRole('button', { name: text('invite.submit') }).click();
  await theirs.getByRole('button', { name: text('welcome.continue') }).click();
  await expect(theirs.getByRole('heading', { name: text('today.latest') })).toBeVisible();

  await page.reload();
  const role = page.getByRole('combobox', { name: text('settings.users.roleOf', { name: OBSERVER.username }) });
  await expect(role).toContainText(text('roles.observer.label'));
  // Only an administrator invites.
  const refused = await context.request.post('/api/account-links', { data: { kind: 'invitation', role: 'admin' } });
  expect(refused.status()).toBe(403);

  // The visits, without anything to review; the favorites are its own.
  await theirs.goto('/visits/review');
  await expect(theirs).toHaveURL(/\/$/);
  await theirs.goto('/visits');
  await expect(theirs.getByRole('tab', { name: text('visits.filters.starred') })).toBeVisible();
  await expect(theirs.getByRole('tab', { name: text('visits.filters.review') })).toBeHidden();
  await expect(theirs).toHaveURL(/\/visits\/\d+/);
  await theirs.getByRole('button', { name: text('visit.addFavorite') }).click();
  await expect(theirs.getByRole('button', { name: text('visit.removeFavorite') })).toBeVisible();
  await expect(theirs.getByRole('button', { name: text('share.copy') })).toBeVisible();
  await theirs.getByRole('button', { name: text('visit.moreActions') }).click();
  await expect(theirs.getByRole('menuitem', { name: text('visit.saveVideo') })).toBeVisible();
  await expect(theirs.getByRole('menuitem', { name: text('visit.notABird') })).toBeHidden();
  await theirs.keyboard.press('Escape');

  // Shared in one press, the same link each time; it opens without an account, and they revoke it in the settings.
  const visitPath = new URL(theirs.url()).pathname;
  const share = async () => {
    const answer = theirs.waitForResponse(response => response.url().endsWith('/share'));
    await theirs.getByRole('button', { name: new RegExp(`${text('share.copy')}|${text('share.copied')}`) }).click();
    return ((await (await answer).json()) as { token: string }).token;
  };
  const token = await share();
  await expect(theirs.getByText(text('share.copied')).first()).toBeVisible();
  expect(await share()).toBe(token);
  const visitor = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const shared = await visitor.newPage();
  await shared.goto(`/s/${token}`);
  await expect(shared.locator('video')).toBeVisible();
  await visitor.close();
  await theirs.goto('/settings/shares');
  await theirs.getByRole('button', { name: text('share.revoke') }).click();
  await expect(theirs.getByRole('button', { name: text('share.revoke') })).toBeHidden();
  expect((await context.request.get(`/api/public/${token}`)).status()).toBe(404);

  // The version and the credits are for everyone, at the end of the settings, where their former page leads too; a new
  // version and the state of the server are not.
  await theirs.goto('/settings/about');
  await expect(theirs).toHaveURL(/\/settings$/);
  await theirs.getByRole('button', { name: text('settings.about.creditsTitle') }).click();
  await expect(theirs.getByRole('dialog').getByRole('link', { name: 'Open-Meteo' })).toBeVisible();
  for (const path of ['/api/release', '/api/status'])
    expect((await context.request.get(path)).status(), path).toBe(403);
  await theirs.goto(visitPath);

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
