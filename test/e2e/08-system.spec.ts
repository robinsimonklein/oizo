import mqtt from 'mqtt';
import { BROKER_URL, FRIGATE_URL, FRIGATE_VERSION } from './support/env';
import { expect, test, text } from './support/fixtures';

const setDown = (down: boolean) => fetch(`${FRIGATE_URL}/__e2e/down/${down ? 1 : 0}`, { method: 'POST' });

test.afterEach(() => setDown(false));

test('shows the machines of the installation, and a device as soon as it reports', async ({ page, goto, target }) => {
  await goto('/', { waitUntil: 'hydration' });
  await page
    .getByRole('link', { name: text('nav.settings') })
    .first()
    .click();
  await page
    .getByRole('link', { name: text('nav.system') })
    .first()
    .click();
  await expect(page).toHaveURL(/\/settings\/system$/);

  // Read at start-up: the application's own server, and Frigate's, each with its figures and a page behind.
  const main = page.locator('#dashboard-panel-settings-system');
  const card = (name: string) => main.getByRole('link').filter({ has: page.getByRole('heading', { name, level: 2 }) });
  await expect(card('Oizo').getByText(text('system.kind.oizo'))).toBeVisible();
  await expect(card('Oizo').getByText(text('system.metric.memory'))).toBeVisible();
  await expect(page.getByText(text('system.addDevice'))).toBeVisible();

  await card('Frigate').click();
  await expect(page).toHaveURL(/\/settings\/system\/devices\/frigate$/);
  await expect(page.getByText(FRIGATE_VERSION)).toBeVisible();
  await expect(page.getByRole('heading', { name: text('system.metric.fps') })).toBeVisible();
  await page.getByRole('link', { name: text('common.back') }).click();
  await expect(page).toHaveURL(/\/settings\/system$/);

  // A device with an agent appears by itself, without reloading the page.
  const id = `camera-${target}`;
  const client = await mqtt.connectAsync(BROKER_URL);
  const report = (cpu: number) =>
    client.publishAsync(
      `oizo/devices/${id}`,
      JSON.stringify({
        name: `Feeder camera ${target}`,
        cpu,
        memory: { used: 200_000_000, total: 400_000_000 },
        temperature: 48.3,
        metrics: { fan_rpm: 2400 },
      }),
      { qos: 1 },
    );
  await report(12);
  const agent = card(`Feeder camera ${target}`);
  await expect(agent.getByText('12%', { exact: true })).toBeVisible();
  await expect(agent.getByText('48°C', { exact: true })).toBeVisible();

  // Its page has the charts, each with its first measure already.
  await agent.click();
  const chart = text('system.historyAria', { metric: text('system.metric.cpu'), device: `Feeder camera ${target}` });
  await expect(page.getByLabel(chart)).toBeVisible();
  // A measure the agent adds gets its own chart.
  await expect(page.getByRole('heading', { name: 'fan_rpm' })).toBeVisible();

  // Its next report replaces the figures: the one above the chart, not the marks of its axis.
  await report(34);
  await expect(page.locator('section header span').getByText('34%', { exact: true })).toBeVisible();
  await client.endAsync();
});

test('says that Frigate no longer answers, rather than that everything works', async ({ page, goto }) => {
  const problem = page.getByRole('link', { name: text('system.problem.frigateDown') });
  const reread = () => page.waitForResponse(response => new URL(response.url()).pathname === '/api/status');

  await setDown(true);
  await goto('/settings/system', { waitUntil: 'hydration' });
  await expect(problem).toContainText(text('errors.frigateStatus', { status: 503 }));
  await expect(page.getByText(text('system.allGood'))).toHaveCount(0);

  await setDown(false);
  await Promise.all([reread(), page.reload()]);
  await expect(page.getByRole('heading', { name: 'Frigate', level: 2 })).toBeVisible();
  await expect(problem).toHaveCount(0);
});

test('says that birds are not recognized without a model', async ({ page, goto }) => {
  await page.route('**/api/status', async route => {
    const response = await route.fetch();
    const status = await response.json();
    await route.fulfill({ response, json: { ...status, model: { ...status.model, present: false } } });
  });
  await goto('/settings/system', { waitUntil: 'hydration' });
  await page.getByRole('link', { name: text('settings.identification.noModel') }).click();
  await expect(page).toHaveURL(/\/settings\/identification$/);
});

test('says where the data is on the page of its own machine', async ({ page, goto }) => {
  await goto('/settings/system/devices/oizo', { waitUntil: 'hydration' });
  await expect(page.getByText(text('system.path.database'))).toBeVisible();
  await expect(page.getByText(/\.sqlite$/)).toBeVisible();
});
