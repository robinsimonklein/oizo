import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import { awaitsIdentification, needsReview, visitBirds, type Visit } from '../../shared/utils/visit';
import type { detectionTable, siteTable, speciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { MAX_ATTEMPTS } from './identification';
import { getSettings } from './settings';
import { speciesName } from './species';

type VisitRow = typeof visitTable.$inferSelect & {
  site: typeof siteTable.$inferSelect;
  species: typeof speciesTable.$inferSelect | null;
  detections: (typeof detectionTable.$inferSelect)[];
};

/** Among the detections that have an image: preferably the visit's species, the best recognized. */
const coverOf = (detections: VisitRow['detections'], speciesId: number | null) => {
  const rank = (detection: VisitRow['detections'][number]) =>
    (detection.speciesId === speciesId ? 2 : 0) + (detection.speciesScore ?? 0);

  return detections
    .filter(detection => detection.hasSnapshot)
    .sort((a, b) => rank(b) - rank(a) || (b.score ?? 0) - (a.score ?? 0))[0];
};

export const toVisit = (visit: VisitRow, locale: Locale = DEFAULT_LOCALE): Visit => {
  const {
    id,
    species,
    speciesId,
    speciesScore,
    reviewedAt,
    favoriteAt,
    lockedAt,
    startedAt,
    endedAt,
    site,
    detections,
  } = visit;

  const cover = coverOf(detections, speciesId);
  const identifying = !species && detections.some(detection => awaitsIdentification(detection, MAX_ATTEMPTS));

  return {
    id,
    speciesId,
    species: species ? speciesName(species, locale) : null,
    scientificName: species?.scientificName ?? null,
    speciesScore,
    identifying,
    reviewed: reviewedAt !== null,
    favorite: favoriteAt !== null,
    locked: lockedAt !== null,
    toReview:
      needsReview({ speciesScore, reviewed: reviewedAt !== null }, getSettings().sureSpeciesScore) ||
      // A finished visit left without a species needs naming, or removing if it was not a bird.
      (!reviewedAt && !species && endedAt !== null && !identifying),
    siteId: site.id,
    site: site.name,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt?.toISOString() ?? null,
    birds: visitBirds(visit),
    coverId: cover?.id ?? null,
    coverBox: cover?.box ?? null,
  };
};

export type VisitFilter = {
  since?: Date;
  speciesId?: number;
  siteId?: number;
  toReview?: boolean;
  favorite?: boolean;
};

/** The visits, from most recent to oldest. Without a period, the last 100. */
export const findVisits = async (
  { since, speciesId, siteId, toReview, favorite }: VisitFilter = {},
  locale: Locale = DEFAULT_LOCALE,
) => {
  const where = {
    // To review: species suggested without enough confidence, or none, not reviewed yet.
    ...(toReview && {
      reviewedAt: { isNull: true as const },
      endedAt: { isNotNull: true as const },
      OR: [{ speciesScore: { lt: getSettings().sureSpeciesScore } }, { speciesId: { isNull: true as const } }],
    }),
    ...(favorite && { favoriteAt: { isNotNull: true as const } }),
    ...(since && { startedAt: { gte: since } }),
    ...(speciesId && { speciesId }),
    ...(siteId && { siteId }),
  };

  const visits = await useDrizzle().query.visitTable.findMany({
    // Drizzle rejects a `where` with `undefined` or a meaningless one: the key is only added when it is useful.
    ...(Object.keys(where).length && { where }),
    orderBy: { startedAt: 'desc' },
    limit: since || toReview || favorite ? 1000 : 100,
    with: { site: true, species: true, detections: true },
  });

  const result = visits.map(visit => toVisit(visit, locale));
  // A visit still being identified is not to be reviewed right away.
  return toReview ? result.filter(visit => visit.toReview) : result;
};

/** The visits of the same site just before and just after, for a merge. */
export const neighbours = async ({ id, siteId, startedAt }: { id: number; siteId: number; startedAt: Date }) => {
  const db = useDrizzle();
  const [previous, next] = await Promise.all([
    db.query.visitTable.findFirst({
      where: { siteId, id: { ne: id }, startedAt: { lte: startedAt } },
      orderBy: { startedAt: 'desc' },
      columns: { id: true },
    }),
    db.query.visitTable.findFirst({
      where: { siteId, id: { ne: id }, startedAt: { gt: startedAt } },
      orderBy: { startedAt: 'asc' },
      columns: { id: true },
    }),
  ]);
  return { previousId: previous?.id ?? null, nextId: next?.id ?? null };
};

/** The other visits of the same site overlapping a visit: when several species share the feeder, each has its own. */
export const companions = async (
  { id, siteId, startedAt, endedAt }: { id: number; siteId: number; startedAt: Date; endedAt: Date | null },
  locale: Locale = DEFAULT_LOCALE,
) => {
  const visits = await useDrizzle().query.visitTable.findMany({
    where: {
      siteId,
      id: { ne: id },
      startedAt: { lte: endedAt ?? new Date() },
      OR: [{ endedAt: { gte: startedAt } }, { endedAt: { isNull: true } }],
    },
    orderBy: { startedAt: 'asc' },
    with: { site: true, species: true, detections: true },
  });
  return visits.map(visit => toVisit(visit, locale));
};
