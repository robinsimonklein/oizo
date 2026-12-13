import mqtt from 'mqtt';
import { BROKER_URL, FRIGATE_VERSION } from './support/env';
import { expect, test, text } from './support/fixtures';

test('shows the machines of the installation, and a device as soon as it reports', async ({ page, goto, target }) => {
  await goto('/', { waitUntil: 'hydration' });
  await page
    .getByRole('link', { name: text('nav.system') })
    .first()
    .click();
  await expect(page).toHaveURL(/\/system$/);

  // Read at start-up: the application's own server, and Frigate's.
  const card = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, level: 2 }) });
  await expect(card('Oizo').getByText(text('system.kind.oizo'))).toBeVisible();
  await expect(card('Oizo').getByRole('heading', { name: text('system.memory') })).toBeVisible();
  await expect(card('Frigate').getByText(FRIGATE_VERSION)).toBeVisible();
  await expect(card('Frigate').getByText(text('system.camera', { name: 'mangeoire' }))).toBeVisible();
  await expect(page.getByText(text('system.addDevice'))).toBeVisible();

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
      }),
      { qos: 1 },
    );
  await report(12);
  const agent = card(`Feeder camera ${target}`);
  await expect(agent.getByText(text('system.online'))).toBeVisible();
  await expect(agent.getByText('12%')).toBeVisible();
  await expect(agent.getByText('48°C')).toBeVisible();

  // Its next report replaces the figures.
  await report(34);
  await expect(agent.getByText('34%')).toBeVisible();
  await client.endAsync();
});
