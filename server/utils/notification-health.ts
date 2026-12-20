import { eq, isNotNull } from 'drizzle-orm';
import { cameraTable, siteTable } from '../database/schema';
import { obstructionOf } from './camera-view';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { brokerStatus } from './mqtt';
import { checkFrigate, fetchCameraFps } from './frigate';
import { translator } from './i18n';
import { clock, isSingleSite, siteVariant, type NotificationDraft } from './notification-rules';

/** An outage is only reported after this delay, so as not to alert on a restart or a brief cut. */
const GRACE = 10 * 60 * 1000;
/** Frigate is only queried from time to time. */
const FRIGATE_EVERY = 5 * 60 * 1000;

const since = new Map<string, number>();
let lastFrigateCheck = 0;
let frigateDown = false;
/** Watched cameras Frigate receives no image from, with their site. */
let silentCameras = new Map<string, string>();

/** Forgets every outage in progress (tests). */
export const resetHealth = () => {
  since.clear();
  lastFrigateCheck = 0;
  frigateDown = false;
  silentCameras = new Map();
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
    url: '/settings/about',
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

/**
 * The cameras attached to a site and enabled in Frigate whose stream brings no image (no frame per second, or no
 * statistics at all). A camera turned off in Frigate's configuration is a choice, not an outage.
 */
const findSilentCameras = async (frigateUrl: string, enabled: string[]) => {
  const fps = await fetchCameraFps(frigateUrl);
  const watched = useDrizzle()
    .select({ camera: cameraTable.frigateName, site: siteTable.name })
    .from(cameraTable)
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .all()
    .filter(({ camera }) => enabled.includes(camera));
  return new Map(watched.filter(({ camera }) => !fps.get(camera)).map(({ camera, site }) => [camera, site]));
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

/** Current outages: MQTT broker cut, Frigate unreachable, camera silent or obstructed. */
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
        silentCameras = await findSilentCameras(frigateUrl, check.cameras).catch(() => silentCameras);
      } else {
        // Frigate down: its own alert covers the cameras.
        silentCameras = new Map();
      }
    }
    drafts.push(track('frigate', frigateDown, now, { key: 'frigateDown' }));
  } else {
    silentCameras = new Map();
  }

  // Cameras back in service, or no longer watched, end their outage.
  for (const name of since.keys()) {
    if (name.startsWith('camera:') && !silentCameras.has(name.slice('camera:'.length))) since.delete(name);
  }
  const single = silentCameras.size > 0 && isSingleSite();
  for (const [camera, site] of silentCameras) {
    drafts.push(track(`camera:${camera}`, true, now, { key: 'cameraSilent', params: { camera, site }, single }));
  }

  if (frigateUrl) drafts.push(...obstructionDrafts());

  return drafts.filter(draft => draft !== null);
};
