import { ADMIN } from './support/env';
import { expect, type Locale, test, text } from './support/fixtures';

const NAMES: Record<Locale, string> = { en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español' };

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('switches the sign-in page between every language', async ({ page, goto }) => {
    await goto('/login', { waitUntil: 'hydration' });
    await expect(page.getByText(text('auth.signInDescription'))).toBeVisible();

    // The language button names the current language; its menu lists them all.
    let current: Locale = 'en';
    for (const locale of ['fr', 'de', 'es', 'en'] as Locale[]) {
      await page.getByRole('button', { name: text('language.current', { language: NAMES[current] }, current) }).click();
      await page.getByRole('menuitemcheckbox', { name: NAMES[locale] }).click();
      current = locale;
      await expect(page.getByText(text('auth.signInDescription', {}, locale))).toBeVisible();
      await expect(page.getByRole('button', { name: text('auth.signIn', {}, locale) })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${locale}`));
    }
  });

  test('follows the browser language on a first visit', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, locale: 'de-DE', storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto('/login');
    await expect(page.getByText(text('auth.signInDescription', {}, 'de'))).toBeVisible();
    await context.close();
  });
});

test('says in the same language that an address leads nowhere, and leads home', async ({ page, goto }) => {
  await goto('/nowhere', { waitUntil: 'hydration' });
  await expect(page.getByRole('heading', { name: text('errorPage.missing') })).toBeVisible();
  await page.getByRole('button', { name: text('errorPage.home') }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();
});

test('saves the language chosen in the settings on the account', async ({ page, goto }) => {
  await goto('/settings/notifications', { waitUntil: 'hydration' });
  const switcher = page.getByRole('combobox', { name: text('language.label') });
  await switcher.click();
  await page.getByRole('option', { name: NAMES.fr }).click();
  await expect(page.getByRole('link', { name: text('nav.today', {}, 'fr') }).first()).toBeVisible();

  // Signed in again from a browser in English, the account keeps French. Another browser: neither the cookies nor the
  // session kept on the device.
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await goto('/login', { waitUntil: 'hydration' });
  await page.getByLabel(text('auth.username')).fill(ADMIN.username);
  await page.getByLabel(text('auth.password'), { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: text('auth.signIn') }).click();
  await expect(page.getByRole('heading', { name: text('today.latest', {}, 'fr') })).toBeVisible();

  // Back to English for the next files.
  await goto('/settings/notifications', { waitUntil: 'hydration' });
  await page.getByRole('combobox', { name: text('language.label', {}, 'fr') }).click();
  await page.getByRole('option', { name: NAMES.en }).click();
  await expect(page.getByRole('link', { name: text('nav.today') }).first()).toBeVisible();
});
