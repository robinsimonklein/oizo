import { consola } from 'consola';
import { eq, isNotNull } from 'drizzle-orm';
import mqtt, { type MqttClient } from 'mqtt';
import type { Settings } from '../../shared/utils/settings';
import type { NightPauseState } from '../../shared/utils/site';
import { isNightPause } from '../../shared/utils/sun';
import { cameraTable, siteTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { fetchCameraRates } from './frigate';
import { brokerKey, brokerOptions } from './mqtt';
import { getSettings } from './settings';

// Frigate's detection is turned off at night, when no bird comes and the noise of a dark image keeps the processor busy.
// What matters is that it is back in the morning. Frigate remembers a detection turned off, even across its own
// restarts (`.runtime_state.json`), so nothing but Oizo would turn it on again. Hence:
// - the state wanted is compared to Frigate's own every minute, and asked again until Frigate has it;
// - what Oizo turned off is kept in the database (`camera.detection_paused_at`), so that a restart does not forget it,
//   and a detection turned off by someone else is never turned on;
// - a pause is only asked on a connection that left the broker a last will: if Oizo disappears, the broker itself
//   turns the detection back on.

const logger = consola.withTag('night-pause');
const TIMEOUT = 5_000;
/** Checks after which a pause asked and still not applied is taken as refused. */
const REFUSED_AFTER = 2;
/** Frigate only refreshes its statistics every 15 seconds: read sooner, they may date from before the order. */
const STATS_DELAY = 30_000;
/** A camera gone from Frigate for this long has been removed: there is nothing left to turn on. */
const FORGOTTEN_AFTER = 48 * 3600_000;

const guards = new Map<string, MqttClient>();
/** Pauses asked in a row that Frigate has not applied. */
const unheeded = new Map<string, number>();
/** When the end of each pause was first asked for. */
const resuming = new Map<string, number>();

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const topicOf = ({ mqttTopicPrefix }: Settings, camera: string) => `${mqttTopicPrefix}/${camera}/detect/set`;

const withTimeout = <T>(promise: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The MQTT broker did not answer')), TIMEOUT);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

/** The connection a camera's pause relies on, once established: losing it turns the detection back on. */
const guardOf = async (settings: Settings, camera: string) => {
  let client = guards.get(camera);
  if (!client) {
    const { mqttUrl, mqttUsername, mqttPassword } = settings;
    client = mqtt.connect({
      ...brokerOptions(mqttUrl),
      ...(mqttUsername ? { username: mqttUsername } : {}),
      ...(mqttPassword ? { password: mqttPassword } : {}),
      reconnectPeriod: 5000,
      // An order is given when it is due, never later.
      queueQoSZero: false,
      will: { topic: topicOf(settings, camera), payload: Buffer.from('ON'), qos: 1, retain: false },
    });
    // The main connection already reports the broker's outages.
    client.on('error', () => {});
    guards.set(camera, client);
  }
  const current = client;
  if (!current.connected) {
    let connected = () => {};
    await withTimeout(
      new Promise<void>(resolve => {
        connected = resolve;
        current.once('connect', connected);
      }),
    ).finally(() => current.off('connect', connected));
  }
  return current;
};

/** Closes a camera's connection. Without a `farewell`, the broker carries out the last will. */
const dropGuard = async (camera: string, farewell = true) => {
  const client = guards.get(camera);
  guards.delete(camera);
  unheeded.delete(camera);
  resuming.delete(camera);
  if (client) await withTimeout(client.endAsync(!farewell || !client.connected)).catch(() => {});
};

const turnOn = async (settings: Settings, camera: string) => {
  const client = await guardOf(settings, camera);
  await withTimeout(client.publishAsync(topicOf(settings, camera), 'ON', { qos: 1 }));
};

const turnOff = async (settings: Settings, camera: string) => {
  const client = await guardOf(settings, camera);
  // Not kept by the client if the connection drops: it would be sent again on the next one, maybe in daylight.
  await withTimeout(client.publishAsync(topicOf(settings, camera), 'OFF', { qos: 0 }));
};

const setPausedAt = (id: number, detectionPausedAt: Date | null) =>
  useDrizzle().update(cameraTable).set({ detectionPausedAt }).where(eq(cameraTable.id, id)).run();

/** Whether the detection of a site's cameras is to be off at `at`: the option is on, and it is night there. */
const isPauseDue = (
  { nightPause, latitude, longitude }: Pick<typeof siteTable.$inferSelect, 'nightPause' | 'latitude' | 'longitude'>,
  at: Date,
) => nightPause && latitude !== null && longitude !== null && isNightPause(at, latitude, longitude);

const camerasWithSite = () =>
  useDrizzle()
    .select({ camera: cameraTable, site: siteTable })
    .from(cameraTable)
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .all();

const apply = async (now: Date) => {
  const settings = getSettings();
  const { mqttUrl, frigateUrl, frigateReadOnly } = settings;
  if (!mqttUrl || !frigateUrl || frigateReadOnly) return 0;

  const cameras = camerasWithSite()
    .map(({ camera, site }) => ({ camera, due: isPauseDue(site, now) }))
    .filter(({ camera, due }) => due || camera.detectionPausedAt);
  if (!cameras.length) return 0;

  // Without an answer, nothing new is paused, but a pause that is over is still ended.
  const rates = await fetchCameraRates(frigateUrl).catch(() => null);
  let orders = 0;
  for (const { camera, due } of cameras) {
    const name = camera.frigateName;
    const detects = rates?.get(name)?.detects ?? null;
    const paused = camera.detectionPausedAt !== null;
    try {
      if (due) {
        resuming.delete(name);
        if (detects) {
          // Written first: an order given and then forgotten would leave the detection off.
          if (!paused) {
            setPausedAt(camera.id, now);
            logger.info(`Detection of ${name} paused for the night`);
          }
          const asked = unheeded.get(name) ?? 0;
          if (asked === REFUSED_AFTER) {
            logger.warn(
              `Frigate does not pause ${name}: is Oizo's MQTT account allowed to write to ${topicOf(settings, name)}?`,
            );
          }
          await turnOff(settings, name);
          unheeded.set(name, asked + 1);
          orders++;
        } else if (paused) {
          if (detects === false) unheeded.delete(name);
          // After a restart, the broker has to be given the last will again.
          await guardOf(settings, name);
        }
      } else {
        const asked = resuming.get(name);
        const confirmed = detects && asked !== undefined && now.getTime() - asked >= STATS_DELAY;
        const removed =
          rates && !rates.has(name) && now.getTime() - camera.detectionPausedAt!.getTime() > FORGOTTEN_AFTER;
        if (confirmed || removed) {
          setPausedAt(camera.id, null);
          await dropGuard(name);
          logger.success(`Detection of ${name} is back on`);
          continue;
        }
        await turnOn(settings, name);
        if (asked === undefined) resuming.set(name, now.getTime());
        orders++;
      }
    } catch (error) {
      logger.warn(`Could not ${due ? 'pause' : 'resume'} the detection of ${name}: ${errorMessage(error)}`);
    }
  }
  return orders;
};

// One at a time: the task, a site just saved and a change of settings may come together.
let queue: Promise<unknown> = Promise.resolve();
const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
  const result = queue.then(job);
  queue = result.catch(() => {});
  return result;
};

/** Brings each camera's detection to what the time of day asks for. Returns the number of orders given to Frigate. */
export const applyNightPause = (now = new Date()) => enqueue(() => apply(now));

/** Same, right after a change of site or of settings, without waiting for it. */
export const applyNightPauseSoon = () => {
  applyNightPause().catch(error => logger.error(error));
};

/**
 * Turns the detection back on with the settings it was paused with, before they stop being usable. A camera that could
 * not be reached stays marked as paused, for the next check.
 */
const release = async (settings: Settings) => {
  if (settings.mqttUrl && !settings.frigateReadOnly) {
    for (const camera of useDrizzle()
      .select()
      .from(cameraTable)
      .where(isNotNull(cameraTable.detectionPausedAt))
      .all()) {
      try {
        await turnOn(settings, camera.frigateName);
        setPausedAt(camera.id, null);
      } catch (error) {
        logger.warn(`Could not resume the detection of ${camera.frigateName}: ${errorMessage(error)}`);
      }
    }
  }
  await Promise.all([...guards.keys()].map(camera => dropGuard(camera)));
};

/** Ends the pauses when the broker, Frigate or the read-only mode changes; the next check starts them again if due. */
export const nightPauseSettingsChanged = (settings: Settings, previous: Settings) =>
  brokerKey(settings) === brokerKey(previous) && settings.frigateReadOnly === previous.frigateReadOnly
    ? Promise.resolve()
    : enqueue(() => release(previous));

/**
 * The application stops: the detection is turned on, since nobody would do it in the morning. The cameras stay marked,
 * and are paused again at the next start if it is still night.
 */
export const stopNightPause = () =>
  enqueue(async () => {
    const settings = getSettings();
    await Promise.all(
      [...guards.keys()].map(async camera => {
        const sent = await turnOn(settings, camera).then(
          () => true,
          () => false,
        );
        await dropGuard(camera, sent);
      }),
    );
  });

/** What the settings show of a camera: paused for the night, or a pause that Frigate does not apply. */
export const nightPauseState = ({
  frigateName,
  detectionPausedAt,
}: Pick<typeof cameraTable.$inferSelect, 'frigateName' | 'detectionPausedAt'>): NightPauseState | null => {
  if (!detectionPausedAt || getSettings().frigateReadOnly) return null;
  return (unheeded.get(frigateName) ?? 0) > REFUSED_AFTER ? 'refused' : 'paused';
};

/** The cameras whose pause is over, but whose detection Frigate has not turned on again yet, with their site. */
export const camerasToResume = (now: Date) => {
  const { mqttUrl, frigateUrl, frigateReadOnly } = getSettings();
  // Another instance answers for the detection when this one is read-only.
  if (!mqttUrl || !frigateUrl || frigateReadOnly) return [];
  return camerasWithSite()
    .filter(({ camera, site }) => camera.detectionPausedAt && !isPauseDue(site, now))
    .map(({ camera, site }) => ({ camera: camera.frigateName, site: site.name }));
};
