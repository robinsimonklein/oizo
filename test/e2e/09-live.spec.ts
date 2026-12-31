import { CAMERAS, FRIGATE_URL, STUB_SPECIES } from './support/env';
import { expect, test, text } from './support/fixtures';

const setFps = (fps: number) => fetch(`${FRIGATE_URL}/__e2e/fps/${fps}`, { method: 'POST' });

test.afterEach(() => setFps(5));

test('shows a bird, then its species, without reloading the page', async ({ page, goto, publishBird }) => {
  test.setTimeout(2 * 60_000);
  await goto('/', { waitUntil: 'hydration' });
  const day = page.locator('[data-visits]');
  const before = Number(await day.getAttribute('data-visits'));

  // An hour ago: closer to the birds of the other files, it would join their visit.
  await publishBird(CAMERAS[1], 3600, true);
  await expect(day).toHaveAttribute('data-visits', String(before + 1), { timeout: 10_000 });
  // The species comes about 15 s after the bird left; the task's next minute is the latest it can be.
  // It is the oldest of the day: the last entry of the thread, but for the sunrise.
  const oldest = day
    .locator('[data-thread] > li')
    .filter({ has: page.getByRole('link') })
    .last();
  await expect(oldest).toContainText(STUB_SPECIES, { timeout: 70_000 });
});

test('says when a camera goes silent, and when it comes back', async ({ page, goto }) => {
  // The cameras are read every minute.
  test.setTimeout(4 * 60_000);
  await goto('/', { waitUntil: 'hydration' });
  const silent = page.getByText(text('camera.silent'));
  await expect(silent).toBeHidden();

  await setFps(0);
  await expect(silent).toBeVisible({ timeout: 80_000 });
  await setFps(5);
  await expect(silent).toBeHidden({ timeout: 80_000 });
});

test('lists what the application does by itself', async ({ page, goto }) => {
  test.setTimeout(2 * 60_000);
  await goto('/settings/system/jobs', { waitUntil: 'hydration' });
  const monitor = page.locator('li').filter({ hasText: text('jobs.name.monitor') });
  await expect(monitor).toContainText(/\d{1,2}:\d{2}/, { timeout: 80_000 });

  // The next run shows by itself. By its exact time: the time shown has no seconds, and a build for the tests
  // (`E2E_FAST_TASKS=1`) runs the task several times a minute.
  const time = monitor.locator('time');
  const shown = await time.getAttribute('datetime');
  await expect(time).not.toHaveAttribute('datetime', shown!, { timeout: 80_000 });

  // The gap between visits is computed every hour: started by hand, it does not wait.
  const gap = page.locator('li').filter({ hasText: text('jobs.name.visit-gap') });
  await gap.getByRole('button').click();
  const before = Date.now();
  await gap.getByRole('button', { name: text('jobs.run') }).click();
  await expect
    .poll(async () => Date.parse((await gap.locator('time').first().getAttribute('datetime')) ?? '') >= before - 1000, {
      timeout: 20_000,
    })
    .toBe(true);
});
