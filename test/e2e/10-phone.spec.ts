import { devices } from '@playwright/test';
import { expect, test, text } from './support/fixtures';

const { userAgent, viewport } = devices['iPhone 15'];

test.describe('on an iPhone, in the browser', () => {
  test.use({ userAgent, viewport });

  test('offers to install the application once, with its help, and keeps it in the settings', async ({
    page,
    goto,
  }) => {
    await goto('/', { waitUntil: 'hydration' });
    await page.getByRole('button', { name: text('install.how') }).click();
    const help = page.getByRole('dialog', { name: text('install.help') });
    await expect(help.getByText(text('install.ios.add'))).toBeVisible();
    await help.getByRole('button', { name: text('install.gotIt') }).click();
    await expect(help).toBeHidden();

    const banner = page
      .locator('[data-slot="root"]')
      .filter({ hasText: text('install.description') })
      .last();
    await banner.getByRole('button').last().click();
    await expect(page.getByText(text('install.description'))).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();
    await expect(page.getByText(text('install.description'))).toBeHidden();

    await goto('/settings', { waitUntil: 'hydration' });
    await page.getByRole('button', { name: text('install.title') }).click();
    await expect(help).toBeVisible();
  });
});

test('does not offer it on a computer', async ({ page, goto }) => {
  await goto('/', { waitUntil: 'hydration' });
  await expect(page.getByRole('heading', { name: text('today.latest') })).toBeVisible();
  await expect(page.getByText(text('install.description'))).toBeHidden();
});
