import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import {
  type FullViews,
  judgeReserve,
  type Reserve,
  RESERVE_IMAGE_WIDTH,
  reserveStateOf,
  type ReserveView,
  reserveView,
  type ReserveZone,
  typicalView,
} from '../../shared/utils/reserve';
import { sunAltitude } from '../../shared/utils/sun';
import { cameraTable, reserveTable, reserveViewTable, siteTable } from '../database/schema';
import { isCameraOnline } from './camera-state';
import { useDrizzle } from './drizzle';
import { camerasChanged } from './events';
import { frigateEndpoint } from './frigate';
import { translator } from './i18n';
import { isSingleSite, type NotificationDraft, siteVariant } from './notification-rules';
import { getSettings } from './settings';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
/** Readings an hour needs to count, out of one every 5 minutes: the median of three leaves out a passing bird. */
const READINGS = 3;

type ReserveRow = typeof reserveTable.$inferSelect;

// The readings of each camera over the hour in progress. In memory: a restart only loses that hour.
const readings = new Map<number, { hour: number; views: ReserveView[] }>();

/** Forgets the readings in progress (tests). */
export const resetReserveReadings = () => readings.clear();

/** Hours since the Unix epoch at a longitude, by the sun: light is compared at the same height of the sun. */
const solarHour = (at: Date, longitude: number) => Math.floor((at.getTime() + (longitude / 360) * DAY) / HOUR);

/** What an image of the camera says of a zone. */
export const readReserve = async (image: Buffer, zone: ReserveZone) => {
  const { data, info } = await sharp(image)
    .resize({ width: RESERVE_IMAGE_WIDTH, withoutEnlargement: true })
    .toColorspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return reserveView({ data, width: info.width, height: info.height, channels: info.channels }, zone);
};

/** Takes an hour of daylight into account. Returns whether what is shown of the reserve changed. */
export const recordHour = (cameraId: number, hour: number, view: ReserveView, at: Date) =>
  useDrizzle().transaction(tx => {
    const reserve = tx.select().from(reserveTable).where(eq(reserveTable.cameraId, cameraId)).get();
    if (!reserve) return false;
    const known = tx.select().from(reserveViewTable).where(eq(reserveViewTable.cameraId, cameraId)).all();
    const full: FullViews = new Map(known.map(row => [row.hour, row.view]));

    const before = reserveOf(reserve);
    const save = (values: Partial<ReserveRow>) => {
      const next = tx.update(reserveTable).set(values).where(eq(reserveTable.cameraId, cameraId)).returning().get()!;
      const after = reserveOf(next);
      return after.state !== before.state || after.level !== before.level;
    };
    const learn = () =>
      tx
        .insert(reserveViewTable)
        .values({ cameraId, hour, view, learnedAt: at })
        .onConflictDoUpdate({
          target: [reserveViewTable.cameraId, reserveViewTable.hour],
          set: { view, learnedAt: at },
        })
        .run();

    const verdict = judgeReserve(view, hour, full);
    if (verdict.kind === 'hidden') return false;

    const learning = at.getTime() < reserve.learnedFrom.getTime() + DAY;
    const reference = known.find(row => row.hour === hour);
    const toLearn = learning && (!reference || reference.learnedAt < reserve.learnedFrom);
    const readable = verdict.kind === 'read' ? verdict.readable.filter(Boolean).length : 0;

    // Most of the zone must tell seeds from nothing, or the level would be that of a corner of it.
    if (verdict.kind === 'unknown' || readable * 2 <= verdict.readable.length) {
      if (toLearn) {
        learn();
        return false;
      }
      if (learning) return false;
      // A whole day was not enough (fog, camera off, or no seeds to see there): it is learned again.
      tx.delete(reserveViewTable).where(eq(reserveViewTable.cameraId, cameraId)).run();
      learn();
      return save({ learnedFrom: at, unreadable: true, level: null, lastLevel: null, recoloredSince: null });
    }

    const recoloredSince = verdict.recolored.map((recolored, index) =>
      recolored ? (reserve.recoloredSince?.[index] ?? at.getTime()) : null,
    );
    const gone = verdict.readable.filter((isReadable, index) => {
      const since = recoloredSince[index];
      // A whole day around the clock has seen every light: what still has another color then is not seeds.
      return isReadable && (verdict.lost[index] || (since != null && at.getTime() - since >= DAY));
    }).length;
    const lastLevel = 1 - gone / readable;
    // What hides the seeds for an hour does not empty the reserve. It was full when it was filled.
    const lasting = Math.max(lastLevel, reserve.lastLevel ?? 1);
    // Seeds only ever go down, so a small rise is a doubt about the reading. Back closer to full than to where it was,
    // the reserve was filled; or it had been misread, when nothing had been said of it yet.
    const previous = reserve.level ?? 1;
    const risen = lasting > (1 + previous) / 2;
    const level = risen ? lasting : Math.min(lasting, previous);
    const refilled = risen && (before.state === 'low' || before.state === 'empty');

    if (lastLevel === 1 && (toLearn || !reference)) learn();
    return save({
      level,
      lastLevel,
      recoloredSince,
      readAt: at,
      unreadable: false,
      // What full looks like is renewed hour by hour, as each one is found full: the light changes with the seasons.
      ...(refilled ? { filledAt: at, learnedFrom: at } : {}),
    });
  });

/** Ends the hour in progress of a camera once it is over. Returns whether what is shown of the reserve changed. */
const closeHour = (cameraId: number, current: number, at: Date) => {
  const open = readings.get(cameraId);
  if (!open || open.hour === current) return false;
  readings.delete(cameraId);
  return open.views.length >= READINGS && recordHour(cameraId, open.hour % 24, typicalView(open.views), at);
};

/**
 * Reads every reserve, by daylight. A site without a position has no known daylight, so its reserves are not read.
 * Returns the number of reserves read.
 */
export const watchReserves = async (now = new Date()) => {
  const { frigateUrl } = getSettings();
  if (!frigateUrl) return 0;

  const reserves = useDrizzle()
    .select({
      reserve: reserveTable,
      frigateName: cameraTable.frigateName,
      obstructedAt: cameraTable.obstructedAt,
      latitude: siteTable.latitude,
      longitude: siteTable.longitude,
    })
    .from(reserveTable)
    .innerJoin(cameraTable, eq(reserveTable.cameraId, cameraTable.id))
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .all();

  let read = 0;
  let changed = false;
  const failures: string[] = [];
  for (const { reserve, frigateName, obstructedAt, latitude, longitude } of reserves) {
    if (latitude === null || longitude === null) continue;
    const { cameraId } = reserve;
    const hour = solarHour(now, longitude);
    changed = closeHour(cameraId, hour, now) || changed;
    // Behind condensation or drops, seeds look like a bare back.
    if (obstructedAt) continue;
    // Frigate goes on serving the last image of a silent camera.
    if (sunAltitude(now, latitude, longitude) <= 0 || isCameraOnline(frigateName) === false) continue;
    try {
      const url = frigateEndpoint(frigateUrl, `api/${encodeURIComponent(frigateName)}/latest.jpg`);
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
      const view = await readReserve(Buffer.from(await response.arrayBuffer()), reserve.zone);
      // The zone may have been traced again, or the reserve filled, while the image was coming.
      const still = useDrizzle()
        .select({ learnedFrom: reserveTable.learnedFrom })
        .from(reserveTable)
        .where(and(eq(reserveTable.cameraId, cameraId), eq(reserveTable.learnedFrom, reserve.learnedFrom)))
        .get();
      const open = readings.get(cameraId) ?? { hour, views: [] };
      if (still) readings.set(cameraId, { hour, views: [...open.views, view] });
      read++;
    } catch (error) {
      failures.push(`${frigateName}: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (changed) camerasChanged();
  // Once the other reserves are read: the "System" screen shows why.
  if (failures.length) throw new Error(failures.join(', '));
  return read;
};

/** Forgets what the full reserve looked like: it is learned again from now on. */
const startOver = (now: Date) => ({
  filledAt: now,
  learnedFrom: now,
  unreadable: false,
  level: null,
  readAt: null,
  lastLevel: null,
  recoloredSince: null,
});

/** Sets where the seeds are in a camera's image, taken to be full as it is. */
export const setReserveZone = (cameraId: number, zone: ReserveZone, now = new Date()) => {
  const values = { zone, ...startOver(now) };
  readings.delete(cameraId);
  useDrizzle().transaction(tx => {
    tx.delete(reserveViewTable).where(eq(reserveViewTable.cameraId, cameraId)).run();
    tx.insert(reserveTable)
      .values({ cameraId, ...values })
      .onConflictDoUpdate({ target: reserveTable.cameraId, set: values })
      .run();
  });
  camerasChanged();
};

/** Someone filled the reserve: what it looks like now is the new reference. False when the camera has no reserve. */
export const refillReserve = (cameraId: number, now = new Date()) => {
  readings.delete(cameraId);
  const found = useDrizzle().transaction(tx => {
    tx.delete(reserveViewTable).where(eq(reserveViewTable.cameraId, cameraId)).run();
    return tx.update(reserveTable).set(startOver(now)).where(eq(reserveTable.cameraId, cameraId)).run().changes > 0;
  });
  if (found) camerasChanged();
  return found;
};

/** Stops watching a camera's reserve. */
export const removeReserve = (cameraId: number) => {
  readings.delete(cameraId);
  useDrizzle().transaction(tx => {
    tx.delete(reserveViewTable).where(eq(reserveViewTable.cameraId, cameraId)).run();
    tx.delete(reserveTable).where(eq(reserveTable.cameraId, cameraId)).run();
  });
  camerasChanged();
};

const reserveOf = (row: ReserveRow): Reserve => ({
  zone: row.zone,
  level: row.level,
  filledAt: row.filledAt.toISOString(),
  state:
    row.level !== null && row.readAt
      ? reserveStateOf(row.level, row.filledAt, row.readAt)
      : row.unreadable
        ? 'unreadable'
        : 'learning',
});

/** The reserves, by camera. */
export const listReserves = () =>
  new Map(
    useDrizzle()
      .select()
      .from(reserveTable)
      .all()
      .map(row => [row.cameraId, reserveOf(row)]),
  );

/** The reserves that run low or are empty: each is said once until it is filled again. */
export const reserveDrafts = (): NotificationDraft[] => {
  const rows = useDrizzle()
    .select({ reserve: reserveTable, site: siteTable.name })
    .from(reserveTable)
    .innerJoin(cameraTable, eq(reserveTable.cameraId, cameraTable.id))
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .all();
  return rows.flatMap(({ reserve, site }) => {
    const { state, filledAt } = reserveOf(reserve);
    if (state !== 'low' && state !== 'empty') return [];
    const key = `notifications.messages.${state === 'low' ? 'seedsLow' : 'seedsEmpty'}`;
    const single = isSingleSite();
    return {
      type: 'seeds' as const,
      key: `seeds:${reserve.cameraId}:${state}:${filledAt}`,
      url: '/',
      render: locale => {
        const t = translator(locale);
        return { title: t(`${key}.title`), body: t(siteVariant(`${key}.body`, single), { site }) };
      },
    };
  });
};
