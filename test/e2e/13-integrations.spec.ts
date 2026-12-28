import { expect, test, text } from './support/fixtures';

test('says in the panel of a service why it could not be connected', async ({ page, goto }) => {
  // As the service's page sends back (`callback.get.ts`).
  await goto('/settings/integrations?netatmo=error&message=Access+denied', { waitUntil: 'hydration' });
  const panel = page.getByRole('dialog', { name: 'Netatmo' });
  await expect(panel.getByText(text('integrations.netatmo.failed'))).toBeVisible();
  await expect(panel.getByText('Access denied')).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/integrations$/);

  // Said once: not when the panel is opened again.
  await panel.getByRole('button', { name: text('common.close') }).click();
  await page.getByRole('button', { name: 'Netatmo' }).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Access denied')).toHaveCount(0);
});

test('saves the credentials of the application, then leaves for the service', async ({ page, goto }) => {
  // The service itself is never reached.
  await page.route('**/api/integrations/netatmo/authorize', route => route.fulfill({ body: 'Netatmo' }));
  await goto('/settings/integrations', { waitUntil: 'hydration' });
  await page.getByRole('button', { name: 'Netatmo' }).click();
  const panel = page.getByRole('dialog', { name: 'Netatmo' });
  const connect = panel.getByRole('button', { name: text('integrations.netatmo.connect') });
  await expect(connect).toBeDisabled();

  await panel.getByLabel(text('integrations.netatmo.clientId')).fill('demo');
  await panel.getByLabel(text('integrations.netatmo.clientSecret')).fill('demo-secret');
  await connect.click();
  await expect(page).toHaveURL(/\/api\/integrations\/netatmo\/authorize$/);
  const saved = await (await page.request.get('/api/integrations')).json();
  expect(saved.netatmo).toMatchObject({ clientId: 'demo', clientSecretSet: true, connected: false });
});
