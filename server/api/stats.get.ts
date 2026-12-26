import { and, eq, inArray, isNotNull, min } from 'drizzle-orm';
import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import type { StatsData } from '../../shared/utils/stats';
import { maxSimultaneous } from '../../shared/utils/visit';
import { siteTable, speciesTable, visitSpeciesTable, visitTable } from '../database/schema';
import { siteNormals } from '../utils/climate-normal';
import { presenceEnd } from '../utils/grouping';
import { sectorCounts } from '../utils/seasonal-rarity';
import { speciesName } from '../utils/species';
import { weatherBetween } from '../utils/weather';

const querySchema = siteQuerySchema.extend({
  since: z.coerce.date().optional(),
  until: z.coerce.date().optional(),
});

/**
 * Visits since `since` and before `until` (ISO dates), for one site or all, reduced to what the charts ask for.
 */
export default defineHandler(async (event): Promise<StatsData> => {
  await requireSession(event);

  const { since, until, site: siteId } = await getValidatedQuery(event, querySchema);
  const where = {
    ...((since || until) && { startedAt: { ...(since && { gte: since }), ...(until && { lt: until }) } }),
    ...(siteId && { siteId }),
  };
  const db = useDrizzle();
  const rows = await db.query.visitTable.findMany({
    ...(Object.keys(where).length && { where }),
    orderBy: { startedAt: 'asc' },
    with: {
      species: { with: { species: true } },
      detections: {
        columns: {
          id: true,
          startedAt: true,
          endedAt: true,
          lastSeenAt: true,
          speciesId: true,
          speciesScore: true,
          hasSnapshot: true,
        },
      },
    },
  });

  const locale = requestLocale(event);
  const species = new Map(
    rows.flatMap(visit => visit.species.map(({ species }) => [species.id, speciesName(species, locale)] as const)),
  );
  const slots = colorSlots(rows.flatMap(visit => visit.species.map(({ species }) => species)));
  // The very first visit of each species, to spot those arriving for the first time.
  const firstSeen = new Map(
    db
      .select({ speciesId: visitSpeciesTable.speciesId, at: min(visitTable.startedAt) })
      .from(visitSpeciesTable)
      .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
      .where(
        and(
          inArray(visitSpeciesTable.speciesId, [...species.keys()]),
          siteId ? eq(visitTable.siteId, siteId) : undefined,
        ),
      )
      .groupBy(visitSpeciesTable.speciesId)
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
  for (const { detections } of rows) {
    for (const detection of detections) {
      const { speciesId } = detection;
      if (!detection.hasSnapshot || speciesId === null) continue;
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
  const weather = weatherBetween(since ?? new Date(0), until ?? new Date(), siteId).map(
    ({ siteId: hourSiteId, time, temperature, areaTemperature, precipitation, snowfall }) => ({
      siteId: hourSiteId,
      time: time.toISOString(),
      temperature,
      // Only when a station replaced it: otherwise the same as `temperature`.
      ...(areaTemperature !== temperature && { areaTemperature }),
      precipitation,
      snowfall,
    }),
  );

  const first = db
    .select({ at: min(visitTable.startedAt) })
    .from(visitTable)
    .where(siteId ? eq(visitTable.siteId, siteId) : undefined)
    .get();

  return {
    firstVisitAt: first?.at?.toISOString() ?? null,
    sites,
    weather,
    normals: siteNormals(siteId),
    sectors: sectorCounts(
      rows.map(visit => visit.siteId),
      [...species.keys()],
    ),
    species: [...species].map(([id, name]) => ({
      id,
      name,
      firstSeenAt: (firstSeen.get(id) ?? new Date()).toISOString(),
      coverId: pinned.get(id) ?? covers.get(id)?.id ?? null,
      color: slots.get(id) ?? null,
    })),
    visits: rows.map(visit => ({
      siteId: visit.siteId,
      species: visit.species.map(({ speciesId, birds }) => ({ id: speciesId, birds })),
      startedAt: visit.startedAt.toISOString(),
      endedAt: visit.endedAt?.toISOString() ?? null,
      birds: maxSimultaneous(visit.detections.map(item => ({ startedAt: item.startedAt, endedAt: presenceEnd(item) }))),
    })),
  };
});
