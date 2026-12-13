import { clipPath, fileExists } from '../../../utils/media-store';
import { defineHandler } from 'nitro/h3';
import { sunMoment } from '../../../../shared/utils/sun';
import type { VisitDetail } from '../../../../shared/utils/visit';
import { neighbours, toVisitDetections, visitRecordings, visitWith } from '../../../utils/visit';
import { seasonalRarity } from '../../../utils/seasonal-rarity';
import { weatherAt } from '../../../utils/weather';

export default defineHandler(async (event): Promise<VisitDetail> => {
  await requireSession(event);
  const locale = requestLocale(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: await routeId(event) },
    with: {
      ...visitWith,
      detections: { orderBy: { startedAt: 'asc' }, with: { camera: true, species: true } },
    },
  });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');

  const { latitude, longitude } = visit.site;
  const placed = latitude !== null && longitude !== null;
  const weather = placed ? weatherAt(visit.siteId, visit.startedAt) : null;

  const summary = toVisit(visit, locale);
  const rarity = seasonalRarity(
    visit.siteId,
    visit.startedAt,
    summary.species.flatMap(item => item.id ?? []),
  );

  return {
    ...summary,
    // How common each species is around the site at the time of the visit, not of the reading.
    species: summary.species.map(item => ({ ...item, rarity: (item.id && rarity.get(item.id)) || null })),
    weather: weather && { ...weather, time: weather.time.toISOString() },
    sun: placed ? sunMoment(visit.startedAt, latitude, longitude) : null,
    ...(await neighbours(visit)),
    recordings: await visitRecordings(visit),
    // The video is copied into the application: it no longer depends on Frigate's retention.
    clip: !!visit.clipSavedAt && fileExists(clipPath(visit.id)),
    detections: toVisitDetections(visit.detections, locale),
  };
});
