import { and, asc, desc, eq, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { consola } from 'consola';
import { LEGACY_PRE_ROLL, VIDEO_TAIL } from '../../shared/utils/visit';
import { cameraTable, detectionTable, visitTable } from '../database/schema';
import { detectionFrame, fetchBirdImage } from './crop';
import { useDrizzle } from './drizzle';
import { frigateEndpoint } from './frigate';
import { clipPath, DETECTION_IMAGES, detectionImagePath, saveResponse } from './media-store';
import { cropScore } from './photo-score';
import { getSettings } from './settings';
import { currentPreRoll } from './pre-roll';
import { recordingsBetween } from './visit';
import { TranslatedError } from './i18n';
import { reportFailure } from './jobs';
import { isDue, MAX_TRIES, retryAt } from './retries';

const logger = consola.withTag('media');

const BATCH = 20;
// A visit that just ended can still be joined by a bird: we wait before copying its video.
const SETTLE = 2 * 60_000;

// Frigate path of the images of a detection taken as they are. `crop.jpg` is cropped on the bird's box.
const FRIGATE_IMAGES = {
  'snapshot.jpg': 'snapshot.jpg',
  'thumbnail.webp': 'thumbnail.webp',
} as const;
const fetchFrigate = (frigateUrl: string, path: string, timeout: number) =>
  fetch(frigateEndpoint(frigateUrl, path), { signal: AbortSignal.timeout(timeout) }).catch(() => null);

/** Copies the images of finished detections. A 404 is final: Frigate has already purged the event. */
export const copyDetectionImages = async (frigateUrl: string, now = Date.now()) => {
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
        isDue(detectionTable.mediaAttempts, detectionTable.mediaRetryAt, now),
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
    if (frame === undefined) {
      reportFailure(new TranslatedError('jobs.reason.noAnswer', { name: 'Frigate' }));
      break;
    }

    for (const image of DETECTION_IMAGES) {
      const path = detectionImagePath(detection.id, image);
      if (!path) {
        outcome = 'gone';
        break;
      }
      // The crop is kept as large as the bird is in its frame: the recording's, when it can be had, often has several
      // times the pixels of the snapshot. Lists ask for it reduced (`?w=`), resized once then kept in the cache.
      const response =
        image === 'crop.jpg'
          ? await fetchBirdImage(frigateUrl, detection, frame).catch((error: unknown) =>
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
        reportFailure(error);
        logger.warn(`Could not copy (${detection.id}): ${error instanceof Error ? error.message : error}`);
        outcome = 'failed';
        break;
      }
    }

    // Frigate unreachable: we will resume on the next run, without counting an attempt.
    if (outcome === 'offline') {
      reportFailure(new TranslatedError('jobs.reason.noAnswer', { name: 'Frigate' }));
      break;
    }
    const attempts = detection.mediaAttempts + 1;
    db.update(detectionTable)
      .set(
        outcome === 'saved'
          ? { mediaSavedAt: new Date(), photoScore: await cropScore(detection.id), mediaRetryAt: null }
          : outcome === 'gone'
            ? { mediaAttempts: MAX_TRIES, mediaRetryAt: null }
            : { mediaAttempts: attempts, mediaRetryAt: retryAt(attempts, now) },
      )
      .where(eq(detectionTable.id, detection.id))
      .run();
    if (outcome === 'saved') done++;
  }
  return done;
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
        isDue(visitTable.clipAttempts, visitTable.clipRetryAt, now),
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
        .set({ clipAttempts: visit.clipAttempts + 1, clipRetryAt: retryAt(visit.clipAttempts + 1, now) })
        .where(eq(visitTable.id, visit.id))
        .run();
    if (!camera) {
      bump();
      continue;
    }

    // The bird's arrival is in the video: it starts as early as Frigate is sure to have kept.
    const preRoll = await currentPreRoll(camera.name, frigateUrl);
    const start = visit.startedAt.getTime() / 1000 - preRoll;
    const end = visit.endedAt!.getTime() / 1000 + VIDEO_TAIL;
    const response = await fetchFrigate(
      frigateUrl,
      `api/${encodeURIComponent(camera.name)}/start/${start}/end/${end}/clip.mp4`,
      5 * 60_000,
    );
    if (!response) {
      reportFailure(new TranslatedError('jobs.reason.noAnswer', { name: 'Frigate' }));
      break;
    }

    try {
      if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
      await saveResponse(response, clipPath(visit.id));
    } catch (error) {
      // No more video at Frigate (404): final.
      if (response.status === 404) {
        db.update(visitTable)
          .set({ clipAttempts: MAX_TRIES, clipRetryAt: null })
          .where(eq(visitTable.id, visit.id))
          .run();
      } else {
        reportFailure(error);
        logger.warn(`Could not copy the video (visit ${visit.id}): ${error instanceof Error ? error.message : error}`);
        bump();
      }
      continue;
    }
    // Where the video joins recordings end to end; asked again later if Frigate does not say now.
    const recordings = await recordingsBetween(frigateUrl, camera.name, visit.startedAt, visit.endedAt, preRoll).catch(
      () => null,
    );
    db.update(visitTable)
      .set({
        clipSavedAt: new Date(now),
        clipStartedAt: visit.startedAt,
        clipEndedAt: visit.endedAt,
        clipPreRoll: preRoll,
        clipRecordings: recordings,
        // Measured again on this copy.
        videoShift: null,
        clipAttempts: 0,
        clipRetryAt: null,
      })
      .where(eq(visitTable.id, visit.id))
      .run();
    done++;
  }
  return done;
};

/**
 * The recordings of copied videos that do not have them yet: copied before they were kept, or while Frigate could not
 * say. Those of the interval the copy covers, which may no longer be the visit's own.
 */
export const fillClipRecordings = async (frigateUrl: string) => {
  const db = useDrizzle();
  const pending = db
    .select({
      id: visitTable.id,
      startedAt: visitTable.clipStartedAt,
      endedAt: visitTable.clipEndedAt,
      preRoll: visitTable.clipPreRoll,
    })
    .from(visitTable)
    .where(and(isNotNull(visitTable.clipSavedAt), isNull(visitTable.clipRecordings)))
    .orderBy(desc(visitTable.startedAt))
    .limit(50)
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
    if (!camera || !visit.startedAt) continue;

    const recordings = await recordingsBetween(
      frigateUrl,
      camera.name,
      visit.startedAt,
      visit.endedAt,
      visit.preRoll ?? LEGACY_PRE_ROLL,
    ).catch(() => null);
    // Frigate unreachable: the next run will ask again.
    if (!recordings) break;
    db.update(visitTable).set({ clipRecordings: recordings }).where(eq(visitTable.id, visit.id)).run();
    done++;
  }
  return done;
};
