import { and, eq, inArray, isNotNull, min } from 'drizzle-orm';
import { defineHandler, getQuery } from 'nitro/h3';
import type { StatsData } from '../../shared/utils/stats';
import { maxSimultaneous } from '../../shared/utils/visit';
import { siteTable, speciesTable, visitTable } from '../database/schema';
import { speciesName } from '../utils/species';
import { weatherBetween } from '../utils/weather';

/** Visits since `since` (ISO date), for one site or all, reduced to what the charts ask for. */
export default defineHandler(async (event): Promise<StatsData> => {
  await requireSession(event);

  const since = new Date(String(getQuery(event).since ?? ''));
  const siteId = siteParam(getQuery(event));
  const where = {
    ...(!Number.isNaN(since.getTime()) && { startedAt: { gte: since } }),
    ...(siteId && { siteId }),
  };
  const db = useDrizzle();
  const rows = await db.query.visitTable.findMany({
    ...(Object.keys(where).length && { where }),
    orderBy: { startedAt: 'asc' },
    with: {
      species: true,
      detections: {
        columns: { id: true, startedAt: true, endedAt: true, speciesId: true, speciesScore: true, hasSnapshot: true },
      },
    },
  });

  const locale = requestLocale(event);
  const species = new Map(rows.flatMap(({ species }) => (species ? [[species.id, speciesName(species, locale)]] : [])));
  // The very first visit of each species, to spot those arriving for the first time.
  const firstSeen = new Map(
    db
      .select({ speciesId: visitTable.speciesId, at: min(visitTable.startedAt) })
      .from(visitTable)
      .where(
        and(inArray(visitTable.speciesId, [...species.keys()]), siteId ? eq(visitTable.siteId, siteId) : undefined),
      )
      .groupBy(visitTable.speciesId)
      .all()
      .map(({ speciesId, at }) => [speciesId!, at!]),
  );

  // Images pinned by hand take precedence.
  const pinned = new Map(
    db
      .select({ id: speciesTable.id, cover: speciesTable.coverDetectionId })
      .from(speciesTable)
      .where(isNotNull(speciesTable.coverDetectionId))
      .all()
      .map(({ id, cover }) => [id, cover!]),
  );

  // The best image of each species over the period: the best recognized detection that has an image.
  const covers = new Map<number, { id: string; score: number }>();
  for (const { speciesId, detections } of rows) {
    if (speciesId === null) continue;
    for (const detection of detections) {
      if (!detection.hasSnapshot || detection.speciesId !== speciesId) continue;
      const score = detection.speciesScore ?? 0;
      if (score > (covers.get(speciesId)?.score ?? -1)) covers.set(speciesId, { id: detection.id, score });
    }
  }

  const sites = db
    .select({ id: siteTable.id, latitude: siteTable.latitude, longitude: siteTable.longitude })
    .from(siteTable)
    .all()
    .flatMap(({ id, latitude, longitude }) =>
      latitude !== null && longitude !== null && (!siteId || id === siteId) ? [{ id, latitude, longitude }] : [],
    );
  const weather = weatherBetween(Number.isNaN(since.getTime()) ? new Date(0) : since, new Date(), siteId).map(
    ({ siteId: hourSiteId, time, temperature, precipitation, snowfall }) => ({
      siteId: hourSiteId,
      time: time.toISOString(),
      temperature,
      precipitation,
      snowfall,
    }),
  );

  return {
    sites,
    weather,
    species: [...species].map(([id, name]) => ({
      id,
      name,
      firstSeenAt: (firstSeen.get(id) ?? new Date()).toISOString(),
      coverId: pinned.get(id) ?? covers.get(id)?.id ?? null,
    })),
    visits: rows.map(({ siteId: visitSiteId, speciesId, startedAt, endedAt, detections }) => ({
      siteId: visitSiteId,
      speciesId,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt?.toISOString() ?? null,
      birds: maxSimultaneous(detections),
    })),
  };
});
