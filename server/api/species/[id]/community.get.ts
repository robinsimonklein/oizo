import { defineHandler } from 'nitro/h3';

/** What iNaturalist's community says of the observations sent of a species. */
export default defineHandler(async event => {
  await requireSession(event);
  const ids = speciesObservations(await routeId(event), await siteQuery(event));
  return inaturalistCommunity(ids, requestLocale(event));
});
