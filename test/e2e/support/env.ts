import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * What the end-to-end tests share between the runner, the fake services and the application: fixed ports (overridable),
 * and one data folder per browser so that each browser goes through the whole story from an empty database.
 */
export const BROKER_PORT = Number(process.env.E2E_BROKER_PORT ?? 18830);
export const FRIGATE_PORT = Number(process.env.E2E_FRIGATE_PORT ?? 15050);

export const BROKER_URL = `mqtt://127.0.0.1:${BROKER_PORT}`;
export const FRIGATE_URL = `http://127.0.0.1:${FRIGATE_PORT}`;

/** Cameras declared by the fake Frigate. The first one gets a position in the wizard, the second one does not. */
export const CAMERAS = ['mangeoire', 'nichoir'] as const;
export const FRIGATE_VERSION = '0.18.0-e2e';

/** The species the stub model always recognizes. */
export const STUB_SPECIES = 'Great tit';

export const DATA_ROOT = join(tmpdir(), 'oizo-e2e');

/** Data of one browser: database, cache (with the stub models) and media. */
export const dataDir = (browser: string) => join(DATA_ROOT, browser);
export const storageStatePath = (browser: string) => join(dataDir(browser), 'admin.json');

/** Each browser listens to its own topics, so that an event published for one does not reach the other. */
export const topicPrefix = (browser: string) => `frigate-${browser}`;

export const ADMIN = { username: 'admin', password: 'oizo-e2e-password' };

/** Where the user's device is, for the "Use my position" button. */
export const POSITION = { latitude: 48.856614, longitude: 2.352222 };
/** That position as a site keeps it: 5 decimals. */
export const POSITION_KEPT = { latitude: '48.85661', longitude: '2.35222' };

/** The environment of the application started for one browser. */
export const appEnv = (browser: string) => ({
  // Required root secret: a fixed test value.
  OIZO_APP_SECRET: 'oizo-e2e-app-secret-of-32-characters',
  OIZO_DB_FILE_NAME: join(dataDir(browser), 'db.sqlite'),
  OIZO_FRIGATE_URL: FRIGATE_URL,
  OIZO_MQTT_URL: BROKER_URL,
  OIZO_MQTT_TOPIC_PREFIX: topicPrefix(browser),
  // Server logs stay quiet unless asked for.
  CONSOLA_LEVEL: process.env.E2E_SERVER_LOGS ? '3' : '1',
});
