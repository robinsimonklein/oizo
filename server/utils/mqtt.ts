import { consola } from 'consola';
import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';
import { DEVICE_TOPIC } from '../../shared/utils/device';
import { backfillDetections } from './backfill';
import { recordAgentMessage } from './devices';
import { statusChanged } from './events';
import { parseDetection } from './frigate';
import { identifySoon } from './identify-soon';
import { ingestDetection } from './ingest';
import { trackJob } from './jobs';
import type { Settings } from '../../shared/utils/settings';
import type { Translate } from '../../shared/utils/locale';
import type { BrokerStatus } from '../../shared/utils/status';
import { translator } from './i18n';
import { getSettings } from './settings';

const logger = consola.withTag('mqtt');

let client: MqttClient | undefined;
const status: BrokerStatus = { state: 'off', error: null, lastMessageAt: null };

export const brokerStatus = (): BrokerStatus => ({ ...status });

// A change of state is told to the browsers that show it; a new attempt failing the same way is not one.
const setStatus = (changes: Pick<BrokerStatus, 'state'> & Partial<BrokerStatus>) => {
  const same = changes.state === status.state && (changes.error === undefined || changes.error === status.error);
  Object.assign(status, changes);
  if (!same) statusChanged();
};

/**
 * A broker address as connection options. mqtt.js would parse it with `url.parse()`, which Node reports as deprecated
 * (DEP0169) on every start: the WHATWG URL does the same here.
 */
export const brokerOptions = (address: string): IClientOptions => {
  const url = new URL(address);
  const protocol = url.protocol.slice(0, -1) as IClientOptions['protocol'];
  return {
    protocol,
    host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
    ...(url.port ? { port: Number(url.port) } : {}),
    ...(protocol?.startsWith('ws') ? { path: `${url.pathname}${url.search}` } : {}),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
  };
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Wait before trying Frigate's history again after the `attempt`-th failure (from 1): Frigate often starts with the
 * application (same compose, host reboot) and takes a while to answer. 5 s, doubled each time, 5 min at most.
 */
export const backfillRetryDelay = (attempt: number) => Math.min(5_000 * 2 ** (attempt - 1), 5 * 60_000);

/** The settings the connection depends on: any other change does not restart it. */
export const brokerKey = ({ mqttUrl, mqttUsername, mqttPassword, mqttTopicPrefix, frigateUrl }: Settings) =>
  JSON.stringify([mqttUrl, mqttUsername, mqttPassword, mqttTopicPrefix, frigateUrl]);

/** Stops the current listener. */
export const stopIngestion = async () => {
  const current = client;
  client = undefined;
  setStatus({ state: 'off', error: null });
  await current?.endAsync(true);
};

/** Listens to Frigate's detections with the current settings. Without a broker address, nothing is listened to. */
export const startIngestion = async () => {
  await stopIngestion();

  const { mqttUrl, mqttUsername, mqttPassword, mqttTopicPrefix, frigateUrl } = getSettings();
  if (!mqttUrl) return;

  const topic = `${mqttTopicPrefix}/events`;
  const current = mqtt.connect({
    ...brokerOptions(mqttUrl),
    ...(mqttUsername ? { username: mqttUsername } : {}),
    ...(mqttPassword ? { password: mqttPassword } : {}),
    reconnectPeriod: 5000,
  });
  client = current;
  setStatus({ state: 'connecting', error: null });

  // Events from a client replaced in the meantime are ignored.
  const isCurrent = () => client === current;

  // What happened while the application was not listening is caught up on every connection, and tried again until
  // Frigate answers.
  let backfilling = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const backfill = async () => {
    clearTimeout(retry);
    if (!frigateUrl || backfilling || !isCurrent()) return;
    backfilling = true;
    try {
      const count = await trackJob('backfill', () => backfillDetections(frigateUrl));
      failures = 0;
      logger.info(`Frigate history replayed (${count} detections)`);
    } catch (error) {
      failures++;
      const delay = backfillRetryDelay(failures);
      logger.warn(`Could not read Frigate history: ${message(error)}. New attempt in ${delay / 1000} s`);
      retry = setTimeout(() => void backfill(), delay);
      retry.unref?.();
    } finally {
      backfilling = false;
    }
  };
  current.on('end', () => clearTimeout(retry));

  current.on('connect', () => {
    if (!isCurrent()) return;
    setStatus({ state: 'connected', error: null });
    backfill();
    current.subscribe(topic, error => {
      if (error) logger.error(`Subscription to ${topic} refused: ${error.message}`);
      else logger.success(`Subscribed to ${topic}`);
    });
    // Devices that report their own state (see `examples/device-agent/`). A broker that refuses this topic leaves
    // the detections untouched.
    current.subscribe(`${DEVICE_TOPIC}/+`, error => {
      if (error) logger.warn(`Subscription to ${DEVICE_TOPIC}/+ refused: ${error.message}`);
    });
  });

  // An outage is only reported once, not on every new attempt.
  current.on('error', error => {
    if (!isCurrent()) return;
    if (status.state !== 'error') logger.error(`Connection failed: ${error.message}`);
    setStatus({ state: 'error', error: error.message });
  });

  current.on('offline', () => {
    if (!isCurrent()) return;
    if (status.state === 'connected') logger.warn('Connection lost, retrying every 5 s');
    if (status.state !== 'error') setStatus({ state: 'connecting' });
  });

  current.on('message', (received, payload) => {
    if (received !== topic) {
      try {
        recordAgentMessage(received, payload);
      } catch (error) {
        logger.error(error);
      }
      return;
    }

    const detection = parseDetection(payload.toString());
    if (!detection) return;

    status.lastMessageAt = new Date().toISOString();
    try {
      ingestDetection(detection);
      if (detection.endedAt) identifySoon();
    } catch (error) {
      logger.error(error);
    }
  });
};

/** Tries a broker without saving anything: `null` if the connection succeeds, otherwise the error message. */
export const testBroker = (url: string, username: string, password: string, t: Translate = translator()) =>
  new Promise<string | null>(resolve => {
    const probe = mqtt.connect({
      ...brokerOptions(url),
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
      reconnectPeriod: 0,
      connectTimeout: 5000,
    });
    const done = (result: string | null) => {
      probe.end(true);
      resolve(result);
    };
    probe.on('connect', () => done(null));
    probe.on('error', error => done(error.message));
    probe.on('close', () => done(t('errors.brokerTimeout')));
  });
