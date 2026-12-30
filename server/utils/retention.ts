import { and, eq, inArray, isNotNull, lt, notExists } from 'drizzle-orm';
import { detectionTable, favoriteTable, visitTable } from '../database/schema';
import { MAX_TRIES } from './retries';
import { clipPath, DETECTION_IMAGES, detectionImagePath, removeFile } from './media-store';
import { removeInaturalistSounds } from './inaturalist-sound';
import { removeInaturalistPhotos } from './inaturalist-video';
import { removeSpectrograms } from './spectrogram';
import { useDrizzle } from './drizzle';
import { allVisitsChanged } from './events';
import { getSettings } from './settings';
import { DAY } from '../../shared/utils/time';

/** Not a favorite, whatever the account. */
const isNoFavorite = () =>
  notExists(
    useDrizzle()
      .select({ id: favoriteTable.visitId })
      .from(favoriteTable)
      .where(eq(favoriteTable.visitId, visitTable.id)),
  );

/**
 * Deletes finished visits older than the configured retention, with their detections and media, except the favorites
 * of any account.
 */
export const purgeOldVisits = (now = Date.now()) => {
  const { retentionDays } = getSettings();
  if (!retentionDays) return 0;

  const db = useDrizzle();
  const limit = new Date(now - retentionDays * DAY);
  const removedDetections: string[] = [];
  const removedVisits: number[] = [];

  const count = db.transaction(tx => {
    const old = tx
      .select({ id: visitTable.id })
      .from(visitTable)
      .where(and(isNotNull(visitTable.endedAt), lt(visitTable.endedAt, limit), isNoFavorite()))
      .all()
      .map(({ id }) => id);

    // Dismissed detections ("not a bird") follow the same retention.
    const dismissed = tx
      .select({ id: detectionTable.id })
      .from(detectionTable)
      .where(and(isNotNull(detectionTable.dismissedAt), lt(detectionTable.startedAt, limit)))
      .all();
    removedDetections.push(...dismissed.map(({ id }) => id));
    tx.delete(detectionTable)
      .where(and(isNotNull(detectionTable.dismissedAt), lt(detectionTable.startedAt, limit)))
      .run();
    // The catch-up resumes after the last known detection: it does not bring back what is deleted here.
    if (!old.length) return 0;

    removedDetections.push(
      ...tx
        .select({ id: detectionTable.id })
        .from(detectionTable)
        .where(inArray(detectionTable.visitId, old))
        .all()
        .map(({ id }) => id),
    );
    removedVisits.push(...old);
    tx.delete(detectionTable).where(inArray(detectionTable.visitId, old)).run();
    tx.delete(visitTable).where(inArray(visitTable.id, old)).run();
    return old.length;
  });

  // Files go once the database is up to date: an orphan file is harmless, a row without a file is not.
  for (const id of removedDetections) for (const image of DETECTION_IMAGES) removeFile(detectionImagePath(id, image));
  for (const id of removedVisits) {
    removeFile(clipPath(id));
    removeSpectrograms(id);
    removeInaturalistSounds(id);
    removeInaturalistPhotos(id);
  }
  if (count) allVisitsChanged();
  return count;
};

/** Deletes copied videos beyond their retention, except those of any account's favorites and of visits reviewed by hand. */
export const purgeOldClips = (now = Date.now()) => {
  const { clipRetentionDays } = getSettings();
  if (!clipRetentionDays) return 0;

  const db = useDrizzle();
  const old = db
    .select({ id: visitTable.id })
    .from(visitTable)
    .where(
      and(
        isNotNull(visitTable.clipSavedAt),
        isNotNull(visitTable.endedAt),
        lt(visitTable.endedAt, new Date(now - clipRetentionDays * DAY)),
        isNoFavorite(),
        // A visit where someone set a species by hand was looked at closely.
        notExists(
          db
            .select({ id: detectionTable.id })
            .from(detectionTable)
            .where(and(eq(detectionTable.visitId, visitTable.id), isNotNull(detectionTable.reviewedAt))),
        ),
      ),
    )
    .all()
    .map(({ id }) => id);
  if (!old.length) return 0;

  // Exhausted attempts keep it from being copied again from Frigate, which might still have it.
  db.update(visitTable)
    .set({ clipSavedAt: null, clipRecordings: null, clipAttempts: MAX_TRIES, clipRetryAt: null })
    .where(inArray(visitTable.id, old))
    .run();
  for (const id of old) {
    removeFile(clipPath(id));
    removeSpectrograms(id);
    removeInaturalistSounds(id);
    removeInaturalistPhotos(id);
  }
  return old.length;
};
