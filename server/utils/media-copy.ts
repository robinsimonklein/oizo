import { and, asc, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { consola } from 'consola';
import { VIDEO_PADDING } from '../../shared/utils/visit';
import { cameraTable, detectionTable, visitTable } from '../database/schema';
import { detectionFrame, fetchBirdImage, type Frame } from './crop';
import { useDrizzle } from './drizzle';
import { frigateEndpoint } from './frigate';
import { clipPath, DETECTION_IMAGES, detectionImagePath, fileExists, saveResponse } from './media-store';
import { getSettings } from './settings';

const logger = consola.withTag('media');

export const MAX_MEDIA_ATTEMPTS = 5;
const BATCH = 20;
// A visit that just ended can still be joined by a bird: we wait before copying its video.
const SETTLE = 2 * 60_000;

// Frigate path of the images of a detection taken as they are. `crop.jpg` is cropped on the bird's box.
const FRIGATE_IMAGES = {
  'snapshot.jpg': 'snapshot.jpg',
  'thumbnail.webp': 'thumbnail.webp',
} as const;
/** Height of `crop.jpg`, which illustrates a species. */
export const CROP_HEIGHT = 240;

const fetchFrigate = (frigateUrl: string, path: string, timeout: number) =>
  fetch(frigateEndpoint(frigateUrl, path), { signal: AbortSignal.timeout(timeout) }).catch(() => null);

/** Copies the images of finished detections. A 404 is final: Frigate has already purged the event. */
export const copyDetectionImages = async (frigateUrl: string) => {
  const db = useDrizzle();
  const pending = db
    .select()
    .from(detectionTable)
    .where(
      and(
        isNull(detectionTable.mediaSavedAt),
        isNotNull(detectionTable.endedAt),
        isNull(detectionTable.dismissedAt),
        eq(detectionTable.hasSnapshot, true),
        lt(detectionTable.mediaAttempts, MAX_MEDIA_ATTEMPTS),
      ),
    )
    .orderBy(asc(detectionTable.startedAt))
    .limit(BATCH)
    .all();

  let done = 0;
  for (const detection of pending) {
    const id = encodeURIComponent(detection.id);
    let outcome: 'saved' | 'gone' | 'failed' | 'offline' = 'saved';
    const frame = await detectionFrame(frigateUrl, detection);
    // Frigate unreachable: we will resume on the next run, without counting an attempt.
    if (frame === undefined) break;

    for (const image of DETECTION_IMAGES) {
      const path = detectionImagePath(detection.id, image);
      if (!path) {
        outcome = 'gone';
        break;
      }
      const response =
        image === 'crop.jpg'
          ? await fetchBirdImage(frigateUrl, detection, frame, { height: CROP_HEIGHT }).catch((error: unknown) =>
              Response.json({ error: String(error) }, { status: 500 }),
            )
          : await fetchFrigate(frigateUrl, `api/events/${id}/${FRIGATE_IMAGES[image]}`, 30_000);
      if (!response) {
        outcome = 'offline';
        break;
      }
      if (response.status === 404) {
        outcome = 'gone';
        break;
      }
      try {
        if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
        await saveResponse(response, path);
      } catch (error) {
        logger.warn(`Could not copy (${detection.id}): ${error instanceof Error ? error.message : error}`);
        outcome = 'failed';
        break;
      }
    }

    // Frigate unreachable: we will resume on the next run, without counting an attempt.
    if (outcome === 'offline') break;
    db.update(detectionTable)
      .set(
        outcome === 'saved'
          ? { mediaSavedAt: new Date() }
          : {
              mediaAttempts: outcome === 'gone' ? MAX_MEDIA_ATTEMPTS : sql`${detectionTable.mediaAttempts} + 1`,
            },
      )
      .where(eq(detectionTable.id, detection.id))
      .run();
    if (outcome === 'saved') done++;
  }
  return done;
};

/**
 * Makes a detection's copied crop (`crop.jpg`) again, from its frame: after a re-identification, an older copy may be
 * Frigate's wider crop. Nothing when the images were not copied: the copy will make it.
 */
export const recopyCrop = async (
  frigateUrl: string,
  detection: { id: string; cameraId: number },
  frame: Frame | null,
) => {
  const path = detectionImagePath(detection.id, 'crop.jpg');
  if (!frame || !fileExists(path)) return;

  const response = await fetchBirdImage(frigateUrl, detection, frame, { height: CROP_HEIGHT });
  if (response?.ok) await saveResponse(response, path!);
};

/** Copies the video of finished visits, copied again if the visit's interval changed. */
export const copyVisitClips = async (frigateUrl: string, now = Date.now()) => {
  if (!getSettings().saveClips) return 0;

  const db = useDrizzle();
  const pending = db
    .select()
    .from(visitTable)
    .where(
      and(
        isNotNull(visitTable.endedAt),
        lt(visitTable.endedAt, new Date(now - SETTLE)),
        lt(visitTable.clipAttempts, MAX_MEDIA_ATTEMPTS),
        or(
          isNull(visitTable.clipSavedAt),
          ne(visitTable.clipStartedAt, visitTable.startedAt),
          ne(visitTable.clipEndedAt, visitTable.endedAt),
        ),
      ),
    )
    .orderBy(asc(visitTable.startedAt))
    .limit(5)
    .all();

  let done = 0;
  for (const visit of pending) {
    const camera = db
      .select({ name: cameraTable.frigateName })
      .from(detectionTable)
      .innerJoin(cameraTable, eq(cameraTable.id, detectionTable.cameraId))
      .where(eq(detectionTable.visitId, visit.id))
      .limit(1)
      .get();
    const bump = () =>
      db
        .update(visitTable)
        .set({ clipAttempts: sql`${visitTable.clipAttempts} + 1` })
        .where(eq(visitTable.id, visit.id))
        .run();
    if (!camera) {
      bump();
      continue;
    }

    const start = visit.startedAt.getTime() / 1000 - VIDEO_PADDING;
    const end = visit.endedAt!.getTime() / 1000 + VIDEO_PADDING;
    const response = await fetchFrigate(
      frigateUrl,
      `api/${encodeURIComponent(camera.name)}/start/${start}/end/${end}/clip.mp4`,
      5 * 60_000,
    );
    if (!response) break;

    try {
      if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
      await saveResponse(response, clipPath(visit.id));
    } catch (error) {
      // No more video at Frigate (404): final.
      if (response.status === 404) {
        db.update(visitTable).set({ clipAttempts: MAX_MEDIA_ATTEMPTS }).where(eq(visitTable.id, visit.id)).run();
      } else {
        logger.warn(`Could not copy the video (visit ${visit.id}): ${error instanceof Error ? error.message : error}`);
        bump();
      }
      continue;
    }
    db.update(visitTable)
      .set({ clipSavedAt: new Date(now), clipStartedAt: visit.startedAt, clipEndedAt: visit.endedAt, clipAttempts: 0 })
      .where(eq(visitTable.id, visit.id))
      .run();
    done++;
  }
  return done;
};
