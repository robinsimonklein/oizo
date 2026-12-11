import { clipPath, fileExists } from '../../../utils/media-store';
import { defineHandler, getRouterParam } from 'nitro/h3';
import { sunMoment } from '../../../../shared/utils/sun';
import { awaitsIdentification, VIDEO_PADDING, type VisitDetail } from '../../../../shared/utils/visit';
import { fetchRecordings } from '../../../utils/frigate';
import { MAX_ATTEMPTS } from '../../../utils/identification';
import { companions, neighbours } from '../../../utils/visit';
import { weatherAt } from '../../../utils/weather';

export default defineHandler(async (event): Promise<VisitDetail> => {
  await requireSession(event);
  const locale = requestLocale(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: Number(getRouterParam(event, 'id')) || 0 },
    with: {
      site: true,
      species: true,
      detections: { orderBy: { startedAt: 'asc' }, with: { camera: true, species: true } },
    },
  });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');

  // Without them the detail view stays readable, only jumping to a detection is less precise.
  const { frigateUrl } = getSettings();
  const camera = visit.detections[0]?.camera.frigateName;
  const padding = VIDEO_PADDING * 1000;
  const recordings =
    frigateUrl && camera
      ? await fetchRecordings(
          frigateUrl,
          camera,
          new Date(visit.startedAt.getTime() - padding),
          new Date((visit.endedAt?.getTime() ?? Date.now()) + padding),
        ).catch(() => [])
      : [];

  const { latitude, longitude } = visit.site;
  const placed = latitude !== null && longitude !== null;
  const weather = placed ? weatherAt(visit.siteId, visit.startedAt) : null;

  return {
    ...toVisit(visit, locale),
    weather: weather && { ...weather, time: weather.time.toISOString() },
    sun: placed ? sunMoment(visit.startedAt, latitude, longitude) : null,
    ...(await neighbours(visit)),
    companions: await companions(visit, locale),
    recordings,
    // The video is copied into the application: it no longer depends on Frigate's retention.
    clip: !!visit.clipSavedAt && fileExists(clipPath(visit.id)),
    detections: visit.detections.map(detection => ({
      id: detection.id,
      startedAt: detection.startedAt.toISOString(),
      endedAt: detection.endedAt?.toISOString() ?? null,
      lastSeenAt: detection.lastSeenAt?.toISOString() ?? null,
      species: detection.species ? speciesName(detection.species, locale) : null,
      speciesScore: detection.speciesScore,
      speciesId: detection.speciesId,
      reviewed: detection.reviewedAt !== null,
      identifying: awaitsIdentification(detection, MAX_ATTEMPTS),
      hasSnapshot: detection.hasSnapshot,
    })),
  };
});
