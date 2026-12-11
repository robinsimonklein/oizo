import { CAMERAS, STUB_SPECIES } from './support/env';
import { expect, test, text } from './support/fixtures';

// Identification runs every minute (Nitro scheduled task): the visit waits for the next run.
const IDENTIFICATION = 100_000;

test('follows a bird from Frigate to a corrected visit', async ({ page, goto, publishBird, subLabels }) => {
  test.setTimeout(3 * 60_000);
  // The camera without a position: every species of the model is allowed there.
  const camera = CAMERAS[1];
  const site = camera.charAt(0).toUpperCase() + camera.slice(1);

  const id = await publishBird(camera);

  // The visit shows up on Today, then gets its species.
  await goto('/', { waitUntil: 'hydration' });
  const visit = page.getByRole('link').filter({ hasText: site }).first();
  await expect(async () => {
    await page.reload();
    await expect(visit).toContainText(STUB_SPECIES, { timeout: 2_000 });
  }).toPass({ timeout: IDENTIFICATION, intervals: [5_000] });

  // Frigate is told which species it was.
  expect(await subLabels()).toContainEqual(expect.objectContaining({ id, subLabel: STUB_SPECIES }));

  await visit.click();
  await expect(page).toHaveURL(/\/visits\/\d+/);
  await expect(page.getByRole('heading', { name: STUB_SPECIES })).toBeVisible();
  await expect(page.getByText('Parus major')).toBeVisible();
  // The model was sure: nothing to review.
  await expect(page.getByText(text('review.which'))).toBeHidden();
  // The image comes from Frigate, through the application.
  const poster = await page.locator('video').getAttribute('poster');
  expect(poster).toBeTruthy();
  expect((await page.request.get(poster!)).ok()).toBe(true);

  // Corrected all the same, from its row of the detailed timeline.
  await page.getByRole('button', { name: text('player.details') }).click();
  await page.getByRole('button', { name: text('visit.changeSpecies') }).click();
  await page.getByPlaceholder(text('review.search')).fill('Periparus ater');
  await page.getByRole('option', { name: /Coal tit/ }).click();
  await expect(page.getByRole('heading', { name: 'Coal tit' })).toBeVisible();
  await expect(page.getByLabel(text('visit.confirmed'))).toBeVisible();
});
