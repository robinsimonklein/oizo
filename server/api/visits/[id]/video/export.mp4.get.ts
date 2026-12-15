import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { toVisit, toVisitDetections, visitRecordings, visitWith } from '../../../../utils/visit';
import { serveVisitExport } from '../../../../utils/video-export';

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

/** A visit's video to keep, with who is on screen and the time burnt in (see `serveVisitExport`). */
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

  const { startedAt, endedAt, identifying, species } = toVisit(visit, locale);
  return serveVisitExport(
    event,
    visit,
    {
      startedAt,
      endedAt,
      identifying,
      species,
      detections: toVisitDetections(visit.detections, locale),
      recordings: await visitRecordings(visit),
    },
    { locale, timeZone: tz },
  );
});
