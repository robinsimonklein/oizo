import type { Page } from '@playwright/test';
import { ADMIN } from './support/env';
import { expect, test, text } from './support/fixtures';

const signIn = async (page: Page, password: string) => {
  await page.getByLabel(text('auth.username')).fill(ADMIN.username);
  await page.getByLabel(text('auth.password'), { exact: true }).fill(password);
  await page.getByRole('button', { name: text('auth.signIn') }).click();
};

test.describe('signed out', () => {
  // A session of its own: signing out revokes it, and the shared one must stay valid for the other files.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('refuses a wrong password, signs in, then signs out', async ({ page, goto }) => {
    // Every page leads to the sign-in.
    await goto('/stats', { waitUntil: 'hydration' });
    await expect(page).toHaveURL(/\/login$/);

    await signIn(page, 'not-the-password');
    await expect(page.getByText(text('auth.errors.INVALID_USERNAME_OR_PASSWORD'))).toBeVisible();

    await signIn(page, ADMIN.password);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();

    await page.getByRole('link', { name: text('settings.myAccount', { name: ADMIN.username }) }).click();
    await page.getByRole('button', { name: text('account.signOut') }).click();
    await expect(page).toHaveURL(/\/login$/);
    await goto('/', { waitUntil: 'hydration' });
    await expect(page).toHaveURL(/\/login$/);
  });

  test('keeps the setup page closed once the administrator exists', async ({ page, goto }) => {
    await goto('/setup', { waitUntil: 'hydration' });
    await expect(page).toHaveURL(/\/login$/);
  });
});
