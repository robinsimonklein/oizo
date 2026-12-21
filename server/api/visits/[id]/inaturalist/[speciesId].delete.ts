import { defineHandler } from 'nitro/h3';

/** Takes an observation of a visit back from iNaturalist. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const id = await routeId(event);
  await removeFromInaturalist(event, id, await routeId(event, 'speciesId'));
  return inaturalistVisit(event, id);
});
