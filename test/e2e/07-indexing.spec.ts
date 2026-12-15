import { expect, test } from './support/fixtures';

// A private instance reachable from the internet stays out of search engines.
test.describe('search engines', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('are disallowed by robots.txt, but for shared links, which link previews read', async ({ request }) => {
    const response = await request.get('/robots.txt');
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
    const rules = await response.text();
    expect(rules).toMatch(/^Disallow: \/$/m);
    expect(rules).toMatch(/^Allow: \/s\/$/m);
    expect(rules).toMatch(/^Allow: \/api\/public\/$/m);
  });

  test('are asked not to index pages, API responses and files', async ({ request }) => {
    for (const path of ['/login', '/api/setup', '/favicon.svg', '/manifest.webmanifest']) {
      const response = await request.get(path);
      expect(response.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
    }
  });

  test('find a robots meta tag in pages', async ({ page, goto }) => {
    await goto('/login', { waitUntil: 'hydration' });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  });
});
