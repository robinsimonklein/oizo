import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@nuxt/test-utils/playwright';
import mqtt from 'mqtt';
import de from '../../../i18n/locales/de.json' with { type: 'json' };
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import es from '../../../i18n/locales/es.json' with { type: 'json' };
import fr from '../../../i18n/locales/fr.json' with { type: 'json' };
import { BROKER_URL, FRIGATE_URL, topicPrefix } from './env';
import type { SubLabelWrite } from './fake-frigate';

export const MESSAGES = { en, fr, de, es };
export type Locale = keyof typeof MESSAGES;

/** An interface text, as the application writes it (`{name}` placeholders only, no plural). */
export const text = (key: string, params: Record<string, string | number> = {}, locale: Locale = 'en') => {
  const value = key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], MESSAGES[locale]);
  if (typeof value !== 'string') throw new Error(`No text for ${key} (${locale})`);
  return value.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
};

type Fixtures = {
  /** The browser of the project: it names the data folder and the MQTT topics of its own application. */
  target: string;
  /**
   * Publishes a bird seen by a camera, from its arrival (20 s ago by default) to its departure, as Frigate does.
   * Returns the event id. `gone`: only its departure is published, for a bird of the past: its arrival alone would
   * count as a bird there ever since.
   */
  publishBird: (_camera: string, _secondsAgo?: number, _gone?: boolean) => Promise<string>;
  /** What Oizo wrote back to the fake Frigate. */
  subLabels: () => Promise<SubLabelWrite[]>;
};

export const test = base.extend<Fixtures>({
  target: async ({}, use, testInfo) => {
    await use(String(testInfo.project.metadata.browser));
  },

  publishBird: async ({ target }, use) => {
    const client = await mqtt.connectAsync(BROKER_URL);
    await use(async (camera, secondsAgo = 20, gone = false) => {
      const id = `${(Date.now() / 1000).toFixed(6)}-${randomUUID().slice(0, 6)}`;
      const start = Date.now() / 1000 - secondsAgo;
      const event = (type: 'new' | 'end', end: number | null) => ({
        type,
        after: {
          id,
          camera,
          label: 'bird',
          top_score: 0.86,
          false_positive: false,
          start_time: start,
          end_time: end,
          has_snapshot: true,
          has_clip: true,
        },
      });
      const topic = `${topicPrefix(target)}/events`;
      if (!gone) await client.publishAsync(topic, JSON.stringify(event('new', null)), { qos: 1 });
      await client.publishAsync(topic, JSON.stringify(event('end', start + 12)), { qos: 1 });
      return id;
    });
    await client.endAsync();
  },

  subLabels: async ({}, use) => {
    await use(async () => (await fetch(`${FRIGATE_URL}/__e2e/sub-labels`)).json() as Promise<SubLabelWrite[]>);
  },
});

export { expect };
