import { and, desc, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { detectionTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';

/**
 * The best image of a period: a favorite visit first, then the best recognized bird. Only detections whose
 * species is the visit's (or confirmed by hand) count, with an image.
 */
export const bestImage = (from: Date, to: Date, siteId?: number) =>
  useDrizzle()
    .select({ detectionId: detectionTable.id, visitId: detectionTable.visitId })
    .from(detectionTable)
    .innerJoin(visitTable, eq(detectionTable.visitId, visitTable.id))
    .where(
      and(
        gte(visitTable.startedAt, from),
        lt(visitTable.startedAt, to),
        siteId === undefined ? undefined : eq(visitTable.siteId, siteId),
        isNotNull(visitTable.speciesId),
        eq(detectionTable.hasSnapshot, true),
        isNull(detectionTable.dismissedAt),
        or(eq(detectionTable.speciesId, visitTable.speciesId), isNotNull(visitTable.reviewedAt)),
      ),
    )
    .orderBy(
      desc(isNotNull(visitTable.favoriteAt)),
      desc(sql`coalesce(${detectionTable.speciesScore}, 0)`),
      desc(detectionTable.score),
    )
    .limit(1)
    .get() ?? null;
