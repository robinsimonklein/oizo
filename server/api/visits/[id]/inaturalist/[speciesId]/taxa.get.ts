import { defineHandler } from 'nitro/h3';

/** The genus and the family a species of a visit can be sent under, asked of iNaturalist. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { scientificName } = await observedBird(event, await routeId(event), await routeId(event, 'speciesId'));
  return widerTaxa(scientificName, requestLocale(event));
});
