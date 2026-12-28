import { expect, test, text } from './support/fixtures';

test('says on the page of a service why it could not be connected', async ({ page, goto }) => {
  // As the service's page sends back (`callback.get.ts`).
  await goto('/settings/integrations/netatmo?outcome=error&message=Access+denied', { waitUntil: 'hydration' });
  await expect(page.getByText(text('integrations.netatmo.failed'))).toBeVisible();
  await expect(page.getByText('Access denied')).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/integrations\/netatmo$/);

  // Said once: not when the page is opened again.
  await page.reload();
  await expect(page.getByRole('button', { name: text('integrations.netatmo.connect') })).toBeVisible();
  await expect(page.getByText('Access denied')).toHaveCount(0);
});

test('saves the credentials of the application, then leaves for the service', async ({ page, goto }) => {
  // The service itself is never reached.
  await page.route('**/api/integrations/netatmo/authorize', route => route.fulfill({ body: 'Netatmo' }));
  await goto('/settings/integrations', { waitUntil: 'hydration' });
  await page.getByRole('link', { name: 'Netatmo' }).click();
  await expect(page).toHaveURL(/\/settings\/integrations\/netatmo$/);
  const connect = page.getByRole('button', { name: text('integrations.netatmo.connect') });
  await expect(connect).toBeDisabled();

  await page.getByLabel(text('integrations.netatmo.clientId')).fill('demo');
  await page.getByLabel(text('integrations.netatmo.clientSecret')).fill('demo-secret');
  await connect.click();
  await expect(page).toHaveURL(/\/api\/integrations\/netatmo\/authorize$/);
  const saved = await (await page.request.get('/api/integrations')).json();
  expect(saved.netatmo).toMatchObject({ clientId: 'demo', clientSecretSet: true, connected: false });
});

test('an unknown service leads nowhere, and says so', async ({ page, goto }) => {
  await goto('/settings/integrations/nothing', { waitUntil: 'hydration' });
  await expect(page.getByRole('heading', { name: text('errorPage.missing') })).toBeVisible();
});
