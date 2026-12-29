import { defineHandler } from 'nitro/h3';
import { ADMIN_ROLE } from '../../../../shared/utils/account';
import { sunMoment } from '../../../../shared/utils/sun';
import type { VisitDetail } from '../../../../shared/utils/visit';
import { inaturalistAccount } from '../../../utils/integrations/inaturalist';

export default defineHandler(async (event): Promise<VisitDetail> => {
  const { user } = await requireSession(event);
  const locale = requestLocale(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: await routeId(event) },
    with: {
      ...visitWith,
      ...ownFavorites(user.id),
      detections: {
        orderBy: { startedAt: 'asc' },
        with: { camera: true, species: true, reviewer: { columns: { name: true } } },
      },
    },
  });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');

  const { latitude, longitude } = visit.site;
  const placed = latitude !== null && longitude !== null;
  const weather = placed ? weatherAt(visit.siteId, visit.startedAt) : null;

  const summary = toVisit(visit, locale);
  const rarity = visitRarity(
    visit.siteId,
    visit.startedAt,
    summary.species.flatMap(item => item.id ?? []),
  );

  return {
    ...summary,
    // How common each species is in the site's sector at the time of the visit, not of the reading.
    species: summary.species.map(item => ({ ...item, rarity: (item.id && rarity.get(item.id)) || null })),
    weather: weather && { ...weather, time: weather.time.toISOString() },
    sun: placed ? sunMoment(visit.startedAt, latitude, longitude) : null,
    ...(await neighbours(visit, locale)),
    ...(await visitVideo(visit)),
    // The video is copied into the application: it no longer depends on Frigate's retention.
    clip: !!visit.clipSavedAt && fileExists(clipPath(visit.id)),
    observations: visitObservations(
      visit.detections.map(item => item.id),
      locale,
    ),
    publishable: user.role === ADMIN_ROLE && inaturalistAccount().connected,
    detections: toVisitDetections(visit.detections, locale, visit.videoShift),
  };
});
