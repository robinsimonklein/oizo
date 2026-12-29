import { desc, isNotNull } from 'drizzle-orm';
import { useRuntimeConfig } from 'nitro/runtime-config';
import type { Translate } from '../../shared/utils/locale';
import type { StorageStatus } from '../../shared/utils/status';
import { detectionTable, visitTable } from '../database/schema';
import { hasModel } from './classifier';
import { cacheDir, dataDir } from './dirs';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { clipPath, DETECTION_IMAGES, detectionImagePath, fileExists, mediaDir } from './media-store';

const SAMPLE = 20;

/**
 * Compares the database with what the folders contain. If `OIZO_MEDIA_DIR`, `OIZO_CACHE_DIR` or `OIZO_DB_FILE_NAME`
 * changed on an existing installation, the database talks about files the new folder does not have: we say so instead
 * of silently starting from scratch. Only a cache left in the data volume is moved automatically (`cache-move.ts`).
 */
export const checkStorage = (t: Translate = translator()): StorageStatus => {
  const db = useDrizzle();
  const problems: string[] = [];

  // The last 20 images and videos copied: a sample is enough to see a changed or emptied folder.
  const images = db
    .select({ id: detectionTable.id })
    .from(detectionTable)
    .where(isNotNull(detectionTable.mediaSavedAt))
    .orderBy(desc(detectionTable.mediaSavedAt))
    .limit(SAMPLE)
    .all();
  const missingImages = images.filter(({ id }) => !fileExists(detectionImagePath(id, DETECTION_IMAGES[0]))).length;
  if (missingImages) {
    problems.push(t('storage.missingImages', { missing: missingImages, sample: images.length, dir: mediaDir() }));
  }

  const clips = db
    .select({ id: visitTable.id })
    .from(visitTable)
    .where(isNotNull(visitTable.clipSavedAt))
    .orderBy(desc(visitTable.clipSavedAt))
    .limit(SAMPLE)
    .all();
  const missingClips = clips.filter(({ id }) => !fileExists(clipPath(id))).length;
  if (missingClips) {
    problems.push(t('storage.missingClips', { missing: missingClips, sample: clips.length, dir: mediaDir() }));
  }

  const lost =
    !hasModel() &&
    !!db
      .select({ id: detectionTable.id })
      .from(detectionTable)
      .where(isNotNull(detectionTable.identifiedAt))
      .limit(1)
      .get();

  return {
    data: dataDir(),
    database: String(useRuntimeConfig().dbFileName),
    media: mediaDir(),
    cache: cacheDir(),
    problems,
    modelLost: lost ? t('storage.missingModel', { dir: cacheDir() }) : null,
  };
};
