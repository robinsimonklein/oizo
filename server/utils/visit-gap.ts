import { and, eq, gte, inArray, isNull } from 'drizzle-orm';
import type { VisitGap } from '../../shared/utils/grouping';
import { cameraTable, detectionTable, siteTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { absencesOf, automaticGap } from './grouping';
import { getSettings } from './settings';

/** The automatic gap is computed from the detections of the last days. */
export const AUTOMATIC_GAP_DAYS = 30;

type Site = Pick<typeof siteTable.$inferSelect, 'visitGapSeconds'>;

/** The gap that ends a visit on a site, in ms: its automatic gap in automatic mode, when it has one. */
export const visitGapOf = (site: Site | undefined) => {
  const { visitGapMode, visitGapSeconds } = getSettings();
  const automatic = visitGapMode === 'auto' ? site?.visitGapSeconds : null;
  return (automatic ?? visitGapSeconds) * 1000;
};

/** Computes again the automatic gap of every site, from its detections of the last days. */
export const updateVisitGaps = (now = new Date()) => {
  const db = useDrizzle();
  const since = new Date(now.getTime() - AUTOMATIC_GAP_DAYS * 86_400_000);
  const sites = db.select().from(siteTable).all();

  return sites.map(site => {
    const cameraIds = db
      .select({ id: cameraTable.id })
      .from(cameraTable)
      .where(eq(cameraTable.siteId, site.id))
      .all()
      .map(({ id }) => id);
    const detections = cameraIds.length
      ? db
          .select({
            startedAt: detectionTable.startedAt,
            endedAt: detectionTable.endedAt,
            lastSeenAt: detectionTable.lastSeenAt,
            speciesId: detectionTable.speciesId,
            speciesScore: detectionTable.speciesScore,
          })
          .from(detectionTable)
          .where(
            and(
              inArray(detectionTable.cameraId, cameraIds),
              isNull(detectionTable.dismissedAt),
              gte(detectionTable.startedAt, since),
            ),
          )
          .all()
      : [];

    const computed = automaticGap(absencesOf(detections, now.getTime()));
    const visitGapSeconds = computed ? computed.gap / 1000 : null;
    db.update(siteTable).set({ visitGapSeconds, visitGapComputedAt: now }).where(eq(siteTable.id, site.id)).run();
    return { siteId: site.id, visitGapSeconds, detections: detections.length };
  });
};

/** Every site's automatic gap and the gap its visits follow, in seconds, for the administration. */
export const visitGaps = (): VisitGap[] => {
  const sites = useDrizzle().select().from(siteTable).orderBy(siteTable.name).all();
  return sites.map(site => ({
    siteId: site.id,
    name: site.name,
    automaticSeconds: site.visitGapSeconds,
    computedAt: site.visitGapComputedAt,
    usedSeconds: visitGapOf(site) / 1000,
  }));
};
