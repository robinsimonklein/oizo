import { defineHandler } from 'nitro/h3';

/** What iNaturalist's community says of the observations sent from a visit. */
export default defineHandler(async event => {
  await requireSession(event);
  const id = await routeId(event);
  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id },
    with: { detections: { columns: { id: true } } },
  });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');
  const locale = requestLocale(event);
  const sent = visitObservations(
    visit.detections.map(item => item.id),
    locale,
  );
  return inaturalistCommunity(
    sent.map(item => item.observationId),
    locale,
  );
});
