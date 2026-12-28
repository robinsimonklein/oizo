import { eq, isNotNull } from 'drizzle-orm';
import { cameraTable, siteTable } from '../database/schema';
import { obstructionOf } from './camera-view';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { brokerStatus } from './mqtt';
import { checkFrigate, fetchCameraRates, type CameraRates } from './frigate';
import { translator } from './i18n';
import { camerasToResume } from './night-pause';
import { clock, isSingleSite, siteVariant, type NotificationDraft } from './notification-rules';

/** An outage is only reported after this delay, so as not to alert on a restart or a brief cut. */
const GRACE = 10 * 60 * 1000;
/** Frigate is only queried from time to time. */
const FRIGATE_EVERY = 5 * 60 * 1000;
/**
 * Below this share of the frames received, the detection is stuck and not just busy: a small processor still goes
 * through about 15% of them on a noisy night, a stuck detector through less than 2%.
 */
const STALLED_SHARE = 0.05;

const since = new Map<string, number>();
let lastFrigateCheck = 0;
let frigateDown = false;
type Fault = { camera: string; site: string; key: 'cameraSilent' | 'cameraStalled' };
/** Watched cameras Frigate receives no image from, or no longer analyzes, by the name their outage is tracked under. */
let cameraFaults = new Map<string, Fault>();

/** Forgets every outage in progress (tests). */
export const resetHealth = () => {
  since.clear();
  lastFrigateCheck = 0;
  frigateDown = false;
  cameraFaults = new Map();
};

type Message = { key: string; params?: Record<string, string>; single?: boolean };

// Process memory: after a restart, the grace period starts over.
const track = (
  name: string,
  down: boolean,
  now: Date,
  { key, params, single = false }: Message,
): NotificationDraft | null => {
  if (!down) {
    since.delete(name);
    return null;
  }
  const start = since.get(name) ?? now.getTime();
  since.set(name, start);
  if (now.getTime() - start < GRACE) return null;
  // One alert per outage, whatever its duration.
  return {
    type: 'health',
    key: `health:${name}:${new Date(start).toISOString()}`,
    url: '/settings/system',
    render: (locale, timeZone) => {
      const t = translator(locale);
      // When the outage started, in the recipient's time zone.
      const named = { ...params, time: clock(new Date(start), locale, timeZone) };
      return {
        title: t(`notifications.messages.${key}.title`, named),
        body: t(siteVariant(`notifications.messages.${key}.body`, single), named),
      };
    },
  };
};

const faultOf = (rates: CameraRates | undefined): Fault['key'] | null => {
  if (!rates?.received) return 'cameraSilent';
  if (rates.analyzed !== null && rates.analyzed < rates.received * STALLED_SHARE) return 'cameraStalled';
  return null;
};

/**
 * The cameras attached to a site and enabled in Frigate whose stream brings no image (no frame per second, or no
 * statistics at all), or whose images are no longer analyzed: the live view then works, but no bird is detected. A
 * camera turned off in Frigate's configuration is a choice, not an outage.
 */
const findCameraFaults = async (frigateUrl: string, enabled: string[]) => {
  const rates = await fetchCameraRates(frigateUrl);
  const watched = useDrizzle()
    .select({ camera: cameraTable.frigateName, site: siteTable.name })
    .from(cameraTable)
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .all()
    .filter(({ camera }) => enabled.includes(camera));
  return new Map(
    watched.flatMap(({ camera, site }): [string, Fault][] => {
      const key = faultOf(rates.get(camera));
      return key ? [[`${key === 'cameraSilent' ? 'camera' : 'stalled'}:${camera}`, { camera, site, key }]] : [];
    }),
  );
};

/** Starts the key of an alert that is not urgent: it waits for the end of the quiet hours. */
const OBSTRUCTED = 'health:obstructed:';
export const isUrgent = ({ type, key }: { type: string; key: string }) =>
  type === 'health' && !key.startsWith(OBSTRUCTED);

/** The cameras whose view is obstructed: `camera-view.ts` already waited for it to last. */
const obstructionDrafts = (): NotificationDraft[] => {
  const cameras = useDrizzle()
    .select({ camera: cameraTable, site: siteTable.name })
    .from(cameraTable)
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .where(isNotNull(cameraTable.obstructedAt))
    .all();
  return cameras.map(({ camera, site }) => {
    const since = camera.obstructedAt!;
    return {
      type: 'health',
      // At most one a day per camera, even if the view comes and goes: rain on the lens, for example.
      key: `${OBSTRUCTED}${camera.frigateName}:${since.toISOString().slice(0, 10)}`,
      url: '/',
      render: (locale, timeZone) => {
        const t = translator(locale);
        const cause = obstructionOf(camera)?.cause;
        const key = 'notifications.messages.cameraObstructed';
        const body = t(`${key}.body`, { site, time: clock(since, locale, timeZone) });
        return {
          title: t(`${key}.title`, { camera: camera.frigateName }),
          body: cause ? `${body} ${t(`${key}.causes.${cause}`)}` : body,
        };
      },
    };
  });
};

/** Current outages: MQTT broker cut, Frigate unreachable, camera silent, no longer analyzed, not back from its night pause or obstructed. */
export const checkHealth = async (now: Date): Promise<NotificationDraft[]> => {
  const { mqttUrl, frigateUrl } = getSettings();
  const drafts: (NotificationDraft | null)[] = [];

  if (mqttUrl) {
    drafts.push(track('mqtt', brokerStatus().state === 'error', now, { key: 'mqttDown' }));
  }

  if (frigateUrl) {
    if (now.getTime() - lastFrigateCheck >= FRIGATE_EVERY) {
      lastFrigateCheck = now.getTime();
      const check = await checkFrigate(frigateUrl);
      frigateDown = !check.ok;
      if (check.ok) {
        // Unreadable statistics say nothing about the cameras: their state is kept until the next check.
        cameraFaults = await findCameraFaults(frigateUrl, check.cameras).catch(() => cameraFaults);
      } else {
        // Frigate down: its own alert covers the cameras.
        cameraFaults = new Map();
      }
    }
    drafts.push(track('frigate', frigateDown, now, { key: 'frigateDown' }));
  } else {
    cameraFaults = new Map();
  }

  // Cameras back in service, or no longer watched, end their outage.
  for (const name of since.keys()) {
    if (/^(camera|stalled):/.test(name) && !cameraFaults.has(name)) since.delete(name);
  }
  const single = cameraFaults.size > 0 && isSingleSite();
  for (const [name, { camera, site, key }] of cameraFaults) {
    drafts.push(track(name, true, now, { key, params: { camera, site }, single }));
  }

  // A night pause that does not end: nothing else would tell, since a detection turned off is not an outage. While
  // Frigate is unreachable, its own alert says it.
  const toResume = frigateDown ? [] : camerasToResume(now);
  for (const name of since.keys()) {
    if (name.startsWith('resume:') && !toResume.some(({ camera }) => name === `resume:${camera}`)) since.delete(name);
  }
  for (const { camera, site } of toResume) {
    const message = { key: 'detectionNotResumed', params: { camera, site }, single: isSingleSite() };
    drafts.push(track(`resume:${camera}`, true, now, message));
  }

  if (frigateUrl) drafts.push(...obstructionDrafts());

  return drafts.filter(draft => draft !== null);
};
