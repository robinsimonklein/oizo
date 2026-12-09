import { CAMERAS, STUB_SPECIES } from './support/env';
import { expect, test, text } from './support/fixtures';

test('identifies without writing anything back to a read-only Frigate', async ({
  page,
  goto,
  publishBird,
  subLabels,
}) => {
  test.setTimeout(3 * 60_000);
  const readOnly = page.getByRole('switch', { name: text('frigate.readOnly') });
  // The badge in the header of every page (two panels side by side in the settings).
  const badge = page.getByText(text('frigate.readOnlyBadge'), { exact: true }).first();

  await goto('/settings/frigate', { waitUntil: 'hydration' });
  await expect(readOnly).not.toBeChecked();
  await readOnly.click();
  await page.getByRole('button', { name: text('common.save') }).click();
  await expect(badge).toBeVisible();

  // Not the camera of the previous file, whose visit this bird would otherwise join.
  const camera = CAMERAS[0];
  const site = camera.charAt(0).toUpperCase() + camera.slice(1);
  const id = await publishBird(camera);

  await goto('/visits', { waitUntil: 'hydration' });
  await expect(badge).toBeVisible();
  const visit = page.getByRole('link').filter({ hasText: site }).filter({ hasText: STUB_SPECIES }).first();
  await expect(async () => {
    await page.reload();
    await expect(visit).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 100_000, intervals: [5_000] });
  expect((await subLabels()).map(write => write.id)).not.toContain(id);

  // Back to normal for the next files.
  await goto('/settings/frigate', { waitUntil: 'hydration' });
  await readOnly.click();
  await page.getByRole('button', { name: text('common.save') }).click();
  await expect(badge).toBeHidden();
});
