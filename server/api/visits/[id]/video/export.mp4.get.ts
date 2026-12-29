import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { sunMoment } from '../../../../../shared/utils/sun';
import { toVisit, toVisitDetections, visitVideo, visitWith } from '../../../../utils/visit';
import { serveVisitExport } from '../../../../utils/video-export';
import { overlayWeather } from '../../../../utils/video-overlay';
import { weatherAt } from '../../../../utils/weather';

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
// The browser's time zone: the clock burnt into the video shows the time its viewer knows, not the server's.
const querySchema = z.object({ tz: z.string().max(64).refine(isTimeZone).optional() });

/** A visit's video to keep, with who is on screen, the time and the weather burnt in (see `serveVisitExport`). */
export default defineHandler(async event => {
  await requireSession(event);
  const locale = requestLocale(event);
  const { tz } = await getValidatedQuery(event, querySchema);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: await routeId(event) },
    with: {
      ...visitWith,
      detections: { orderBy: { startedAt: 'asc' }, with: { camera: true, species: true } },
    },
  });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');

  // The weather when the visit began, as on its page: only a placed site has one.
  const { latitude, longitude } = visit.site;
  const placed = latitude !== null && longitude !== null;
  const night = placed && sunMoment(visit.startedAt, latitude, longitude)?.phase === 'night';
  const weather = overlayWeather(
    placed ? weatherAt(visit.siteId, visit.startedAt) : null,
    night,
    locale,
    translatorFor(event),
  );

  const { startedAt, endedAt, identifying, species } = toVisit(visit, locale);
  return serveVisitExport(
    event,
    visit,
    {
      startedAt,
      endedAt,
      identifying,
      species,
      detections: toVisitDetections(visit.detections, locale, visit.videoShift),
      ...(await visitVideo(visit)),
    },
    { locale, timeZone: tz, weather },
  );
});
