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
    await expect(page.getByRole('region', { name: text('today.now') })).toBeVisible();
    await expect(page.getByText(text('install.description'))).toBeHidden();

    await goto('/settings', { waitUntil: 'hydration' });
    await page.getByRole('button', { name: text('install.title') }).click();
    await expect(help).toBeVisible();
  });

  test('scrolls the page itself between its two bars, and finds a list again where it was left', async ({
    page,
    goto,
  }) => {
    await goto('/settings', { waitUntil: 'hydration' });
    const tabs = page.getByRole('navigation', { name: text('nav.main') });
    const scrolled = () => page.evaluate(() => Math.round(window.scrollY));
    // Clicked from the page: Playwright first scrolls a sticky bar's own place into view.
    const click = (href: string, bar: string) =>
      page
        .locator(`${bar} a[href="${href}"]`)
        .first()
        .evaluate((link: HTMLElement) => link.click());

    // The sites come after the page, and push the rest down.
    await expect(page.locator('a[href^="/settings/sites/"]').first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 200));
    await expect.poll(scrolled).toBe(200);
    await expect(page.locator('[data-app-navbar]')).toBeInViewport({ ratio: 1 });
    await expect(tabs).toBeInViewport({ ratio: 1 });

    // The tab bar floats over the page, whose end still comes above it.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect
      .poll(() =>
        page.evaluate(() => {
          const bar = document.querySelector('[data-tab-bar]')!;
          const ends = [...document.querySelectorAll('a, button')]
            .filter(element => !bar.contains(element) && element.getClientRects().length)
            .map(element => element.getBoundingClientRect().bottom);
          return Math.max(...ends) <= bar.getBoundingClientRect().top;
        }),
      )
      .toBe(true);
    await page.evaluate(() => window.scrollTo(0, 200));

    await click('/settings/storage', 'body');
    await expect(page).toHaveURL(/\/settings\/storage$/);
    await expect.poll(scrolled).toBe(0);
    await click('/settings', '[data-app-navbar]');
    await expect(page).toHaveURL(/\/settings$/);
    await expect.poll(scrolled).toBe(200);
  });

  test('keeps the visits aside while the settings are shown', async ({ page, goto }) => {
    await goto('/visits', { waitUntil: 'hydration' });
    const list = page.locator('#dashboard-panel-visits');
    await expect(list.locator('a[href^="/visits/"]').first()).toBeVisible();
    // Marked: a list built again would come back without it.
    await list.evaluate(element => element.setAttribute('data-same', ''));

    const tabs = page.getByRole('navigation', { name: text('nav.main') });
    await tabs.getByRole('link', { name: text('nav.settings') }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await tabs.getByRole('link', { name: text('nav.visits') }).click();
    await expect(list).toHaveAttribute('data-same', '');
  });

  test('shows what it last knew before the server has answered', async ({ page, goto }) => {
    await goto('/visits', { waitUntil: 'hydration' });
    const first = page.locator('#dashboard-panel-visits a[href^="/visits/"]').first();
    await expect(first).toBeVisible();

    // The server no longer answers about the visits.
    await page.route(/\/api\/visits(\?|\/\d+$)/, () => {});
    await page.reload();
    await expect(first).toBeVisible();
    // A visit opens on what the list says of it.
    await first.click();
    await expect(page.locator('#dashboard-panel-visit-detail h2').first()).toBeVisible();
  });
});

test('does not offer it on a computer', async ({ page, goto }) => {
  await goto('/', { waitUntil: 'hydration' });
  await expect(page.getByRole('region', { name: text('today.now') })).toBeVisible();
  await expect(page.getByText(text('install.description'))).toBeHidden();
});
