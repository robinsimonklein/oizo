import { statSync } from 'node:fs';
import { and, isNotNull, isNull, lt, min } from 'drizzle-orm';
import { useRuntimeConfig } from 'nitro/runtime-config';
import type { Translate } from '../../shared/utils/locale';
import type { AppStatus } from '../../shared/utils/status';
import { detectionTable, visitTable } from '../database/schema';
import { checkStorage } from './storage-check';
import { mediaUsage } from './media-store';
import { hasModel, modelPath } from './classifier';
import { useDrizzle } from './drizzle';
import { checkFrigate } from './frigate';
import { MAX_ATTEMPTS } from './identification';
import { brokerStatus } from './mqtt';
import { translator } from './i18n';
import { getSettings } from './settings';

const fileSize = (path: string) => {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
};

/** The application's state for the "About and diagnostics" screen. */
export const appStatus = async (t: Translate = translator()): Promise<AppStatus> => {
  const db = useDrizzle();
  const { frigateUrl } = getSettings();
  const dbFile = String(useRuntimeConfig().dbFileName);

  const pending = await db.$count(
    detectionTable,
    and(
      isNull(detectionTable.identifiedAt),
      isNotNull(detectionTable.endedAt),
      lt(detectionTable.identificationAttempts, MAX_ATTEMPTS),
    ),
  );
  const oldest = db
    .select({ at: min(visitTable.startedAt) })
    .from(visitTable)
    .get()?.at;

  return {
    frigate: frigateUrl ? await checkFrigate(frigateUrl, t) : null,
    broker: brokerStatus(),
    model: { present: hasModel(), path: modelPath() },
    identification: { pending },
    storage: checkStorage(t),
    media: mediaUsage(),
    database: {
      size: fileSize(dbFile) + fileSize(`${dbFile}-wal`),
      visits: await db.$count(visitTable),
      detections: await db.$count(detectionTable),
      oldestVisit: oldest ? new Date(oldest).toISOString() : null,
    },
  };
};
