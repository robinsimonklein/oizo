import { and, desc, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { detectionTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';

/**
 * The best image of a period: a favorite visit first, then the best recognized bird. Only birds whose species is
 * certain count (the model is sure, or someone set it), with an image.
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
        isNotNull(detectionTable.speciesId),
        or(isNotNull(detectionTable.reviewedAt), gte(detectionTable.speciesScore, getSettings().sureSpeciesScore)),
        eq(detectionTable.hasSnapshot, true),
        isNull(detectionTable.dismissedAt),
      ),
    )
    .orderBy(
      desc(isNotNull(visitTable.favoriteAt)),
      desc(sql`coalesce(${detectionTable.speciesScore}, 0)`),
      desc(detectionTable.score),
    )
    .limit(1)
    .get() ?? null;
