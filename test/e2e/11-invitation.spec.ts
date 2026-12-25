import type { Browser, Page } from '@playwright/test';
import { expect, test, text } from './support/fixtures';

const MEMBER = { username: 'louise', password: 'louise-password' };

/** Someone else's browser, signed in to nothing. */
const visitor = async (browser: Browser, target: string) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'en-GB' });
  // As in `setup.setup.ts`: Playwright's WebKit has no push service.
  if (target === 'webkit') await context.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'));
  return context.newPage();
};

const createLink = async (page: Page) => {
  await page.getByRole('button', { name: text('settings.users.createLink') }).click();
  const field = page.getByRole('textbox', { name: text('settings.users.ready') });
  await expect(page.getByRole('img', { name: text('settings.users.qr') })).toBeVisible();
  const url = await field.inputValue();
  await page.getByRole('button', { name: text('settings.users.done') }).click();
  return url;
};

const choosePassword = async (page: Page, password: string) => {
  await page.getByLabel(text('auth.password'), { exact: true }).fill(password);
  await page.getByLabel(text('auth.confirmPassword')).fill(password);
};

test('invites someone, who chooses their account, then their new password', async ({ page, goto, browser, target }) => {
  await goto('/settings/users', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: text('settings.users.invite') }).click();
  await page.getByLabel(text('settings.users.label')).fill('Louise');
  const invitation = await createLink(page);
  expect(invitation).toMatch(/\/invite#[0-9a-f]{48}$/);
  await expect(page.getByText(text('settings.users.invitationFor', { name: 'Louise' }))).toBeVisible();

  // The administrator opening it does not use it.
  const own = await page.context().newPage();
  await own.goto(invitation);
  await expect(own.getByText(text('invite.signedIn', { name: 'admin' }))).toBeVisible();
  await own.close();

  const guest = await visitor(browser, target);
  // The token never reaches the server in an address.
  const addresses: string[] = [];
  guest.on('request', request => addresses.push(request.url(), request.headers().referer ?? ''));
  await guest.goto(invitation);
  const token = new URL(invitation).hash.slice(1);
  await guest.getByLabel(text('auth.username')).fill('admin');
  await choosePassword(guest, MEMBER.password);
  await guest.getByRole('button', { name: text('invite.submit') }).click();
  await expect(guest.getByText(text('auth.errors.USERNAME_IS_ALREADY_TAKEN'))).toBeVisible();
  await guest.getByLabel(text('auth.username')).fill(MEMBER.username);
  await guest.getByRole('button', { name: text('invite.submit') }).click();
  await expect(guest).toHaveURL(/\/onboarding$/);
  // `request.url()` keeps the fragment, which is not sent: only what comes before it counts.
  expect(addresses.map(address => address.split('#')[0]).filter(address => address!.includes(token))).toEqual([]);

  // Used once.
  const late = await visitor(browser, target);
  await late.goto(invitation);
  await expect(late.getByText(text('accountLink.title'))).toBeVisible();

  // The account is there, without its invitation; its password is reset by a link too.
  await goto('/settings/users', { waitUntil: 'hydration' });
  await expect(page.getByText(text('settings.users.pending'))).toBeHidden();
  await page.getByRole('button', { name: text('settings.users.resetFor', { name: MEMBER.username }) }).click();
  const reset = await createLink(page);

  await late.goto(reset);
  await expect(late.getByLabel(text('auth.username'))).toHaveValue(MEMBER.username);
  await choosePassword(late, 'another-password');
  await late.getByRole('button', { name: text('resetPassword.submit') }).click();
  await expect(late).toHaveURL(/\/onboarding$/);

  // The session opened with the old password is closed.
  await guest.goto('/');
  await expect(guest).toHaveURL(/\/login$/);
  await guest.context().close();
  await late.context().close();
});

test('refuses a made-up link and an open sign-up', async ({ browser, target, page, goto }) => {
  await goto('/', { waitUntil: 'hydration' });
  const origin = new URL(page.url()).origin;
  const guest = await visitor(browser, target);
  await guest.goto(`${origin}/invite#0000`);
  await expect(guest.getByText(text('accountLink.title'))).toBeVisible();

  const post = (path: string, data: object) => guest.request.post(`${origin}${path}`, { data });
  const account = { username: 'intruder', password: 'intruder-password' };
  expect((await post('/api/account-links/accept', { ...account, token: '0000', role: 'admin' })).status()).toBe(404);
  expect((await post('/api/account-links', { kind: 'invitation', role: 'admin' })).status()).toBe(401);
  const signUp = await post('/api/auth/sign-up/email', { ...account, name: 'x', email: 'x@oizo.test' });
  expect(signUp.ok()).toBe(false);
  await guest.context().close();
});
