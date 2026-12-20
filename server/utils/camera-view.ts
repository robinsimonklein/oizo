import { and, eq, gte, isNotNull, lt } from 'drizzle-orm';
import sharp from 'sharp';
import { isObstructed, type Obstruction, probableCause, viewDetail } from '../../shared/utils/camera-view';
import { sunAltitude } from '../../shared/utils/sun';
import { cameraTable, cameraViewTable, siteTable } from '../database/schema';
import { isCameraOnline } from './camera-state';
import { useDrizzle } from './drizzle';
import { camerasChanged } from './events';
import { frigateEndpoint } from './frigate';
import { getSettings } from './settings';
import { weatherBetween } from './weather';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Clear days a view is compared to: the reference follows the seasons, and what changes slowly in the garden. */
export const REFERENCE_DAYS = 30;
/** Only what lasts this long counts: a bird on the lens, someone at the feeder or a broken image does not. */
const LASTING = 30 * MINUTE;
/** Readings needed over that time, one every 5 minutes: a single one may be missing. */
const READINGS = 5;
/** Width images are measured at: fine detail remains, and most of the sensor's noise is averaged out. */
const WIDTH = 320;
/** The weather that may explain an obstruction: since the evening before for one found in the morning. */
const CAUSE_HOURS = 12;

type Reading = { at: number; detail: number };
// The last readings of each camera, by its id. In memory: after a restart, the next half hour fills them again.
const readings = new Map<number, Reading[]>();

/** Forgets the readings in progress (tests). */
export const resetCameraViews = () => readings.clear();

/** The detail of an image, as `viewDetail` measures it. */
export const measureView = async (image: Buffer) => {
  const { data, info } = await sharp(image).resize(WIDTH).greyscale().raw().toBuffer({ resolveWithObject: true });
  return viewDetail(data, info.width, info.height);
};

/** The day a moment belongs to at a longitude, by the sun. */
const solarDay = (now: Date, longitude: number) => Math.floor((now.getTime() + (longitude / 360) * DAY) / DAY);

/**
 * Takes a camera's view into account: judged against the clear days before, then added to today's unless it is
 * obstructed. Returns whether the camera's state changed.
 */
export const recordView = (cameraId: number, longitude: number, detail: number, now: Date) => {
  const recent = [...(readings.get(cameraId) ?? []), { at: now.getTime(), detail }].filter(
    reading => reading.at > now.getTime() - LASTING,
  );
  readings.set(cameraId, recent);
  if (recent.length < READINGS) return false;

  // The best of the last half hour: low only if the view was never clear meanwhile.
  const lasting = Math.max(...recent.map(reading => reading.detail));
  const today = solarDay(now, longitude);
  const db = useDrizzle();
  return db.transaction(tx => {
    const camera = tx.select().from(cameraTable).where(eq(cameraTable.id, cameraId)).get();
    if (!camera) return false;
    const clearDays = tx
      .select({ detail: cameraViewTable.detail })
      .from(cameraViewTable)
      .where(
        and(
          eq(cameraViewTable.cameraId, cameraId),
          gte(cameraViewTable.day, today - REFERENCE_DAYS),
          lt(cameraViewTable.day, today),
          isNotNull(cameraViewTable.detail),
        ),
      )
      .all()
      .map(row => row.detail!);
    const obstructed = isObstructed(lasting, clearDays);

    const ofToday = and(eq(cameraViewTable.cameraId, cameraId), eq(cameraViewTable.day, today));
    const known = tx.select().from(cameraViewTable).where(ofToday).get();
    // A day obstructed at some point is left out as a whole: the view was already failing before it was noticed.
    if (!known) {
      tx.insert(cameraViewTable)
        .values({ cameraId, day: today, detail: obstructed ? null : lasting })
        .run();
    } else if (known.detail !== null && (obstructed || lasting < known.detail)) {
      tx.update(cameraViewTable)
        .set({ detail: obstructed ? null : lasting })
        .where(ofToday)
        .run();
    }
    tx.delete(cameraViewTable)
      .where(and(eq(cameraViewTable.cameraId, cameraId), lt(cameraViewTable.day, today - REFERENCE_DAYS)))
      .run();

    if (obstructed === !!camera.obstructedAt) return false;
    tx.update(cameraTable)
      .set({ obstructedAt: obstructed ? new Date(recent[0]!.at) : null })
      .where(eq(cameraTable.id, cameraId))
      .run();
    return true;
  });
};

/**
 * Looks at every camera that gives images, by daylight: at night there is no detail to lose. A site without a position
 * has no known daylight, so its cameras are not watched. Returns the number of cameras read.
 */
export const watchCameraViews = async (now = new Date()) => {
  const { frigateUrl } = getSettings();
  if (!frigateUrl) return 0;

  const cameras = useDrizzle()
    .select({
      id: cameraTable.id,
      frigateName: cameraTable.frigateName,
      obstructedAt: cameraTable.obstructedAt,
      latitude: siteTable.latitude,
      longitude: siteTable.longitude,
    })
    .from(cameraTable)
    .innerJoin(siteTable, eq(cameraTable.siteId, siteTable.id))
    .all();

  let read = 0;
  let changed = false;
  const failures: string[] = [];
  for (const { id, frigateName, obstructedAt, latitude, longitude } of cameras) {
    if (latitude === null || longitude === null) {
      // No longer watched: what was said of its view would stay forever.
      if (obstructedAt) relearnView(id);
      continue;
    }
    if (sunAltitude(now, latitude, longitude) <= 0) continue;
    // Frigate goes on serving the last image of a silent camera.
    if (!isCameraOnline(frigateName)) continue;
    try {
      const url = frigateEndpoint(frigateUrl, `api/${encodeURIComponent(frigateName)}/latest.jpg`);
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
      const detail = await measureView(Buffer.from(await response.arrayBuffer()));
      changed = recordView(id, longitude, detail, now) || changed;
      read++;
    } catch (error) {
      failures.push(`${frigateName}: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (changed) camerasChanged();
  // Once the other cameras are read: the "System" screen shows why.
  if (failures.length) throw new Error(failures.join(', '));
  return read;
};

/** Forgets what a camera's clear view looks like, to learn it again from now on (moved, cleaned, other stream). */
export const relearnView = (cameraId: number) => {
  const db = useDrizzle();
  readings.delete(cameraId);
  db.transaction(tx => {
    tx.delete(cameraViewTable).where(eq(cameraViewTable.cameraId, cameraId)).run();
    tx.update(cameraTable).set({ obstructedAt: null }).where(eq(cameraTable.id, cameraId)).run();
  });
  camerasChanged();
};

/** What hides a camera's view, and probably why according to the weather of the hours before. */
export const obstructionOf = (camera: { siteId: number; obstructedAt: Date | null }): Obstruction | null => {
  const { obstructedAt, siteId } = camera;
  if (!obstructedAt) return null;
  const from = new Date(Math.floor(obstructedAt.getTime() / HOUR) * HOUR - CAUSE_HOURS * HOUR);
  return {
    since: obstructedAt.toISOString(),
    cause: probableCause(weatherBetween(from, obstructedAt, siteId)),
  };
};

/** Clear days known of each camera, by its id. */
export const clearDaysKnown = () => {
  const rows = useDrizzle()
    .select({ cameraId: cameraViewTable.cameraId })
    .from(cameraViewTable)
    .where(isNotNull(cameraViewTable.detail))
    .all();
  return new Map([...Map.groupBy(rows, row => row.cameraId)].map(([id, days]) => [id, days.length]));
};
