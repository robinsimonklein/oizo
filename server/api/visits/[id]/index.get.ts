import { clipPath, fileExists } from '../../../utils/media-store';
import { defineHandler, getRouterParam } from 'nitro/h3';
import { sunMoment } from '../../../../shared/utils/sun';
import type { VisitDetail } from '../../../../shared/utils/visit';
import { neighbours, toVisitDetections, visitRecordings, visitWith } from '../../../utils/visit';
import { weatherAt } from '../../../utils/weather';

export default defineHandler(async (event): Promise<VisitDetail> => {
  await requireSession(event);
  const locale = requestLocale(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: Number(getRouterParam(event, 'id')) || 0 },
    with: {
      ...visitWith,
      detections: { orderBy: { startedAt: 'asc' }, with: { camera: true, species: true } },
    },
  });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');

  const { latitude, longitude } = visit.site;
  const placed = latitude !== null && longitude !== null;
  const weather = placed ? weatherAt(visit.siteId, visit.startedAt) : null;

  return {
    ...toVisit(visit, locale),
    weather: weather && { ...weather, time: weather.time.toISOString() },
    sun: placed ? sunMoment(visit.startedAt, latitude, longitude) : null,
    ...(await neighbours(visit)),
    recordings: await visitRecordings(visit),
    // The video is copied into the application: it no longer depends on Frigate's retention.
    clip: !!visit.clipSavedAt && fileExists(clipPath(visit.id)),
    detections: toVisitDetections(visit.detections, locale),
  };
});
