import { defineHandler } from 'nitro/h3';

export default defineHandler(async event => {
  await requireSession(event);

  const species = findSeenSpecies(await routeId(event), await siteQuery(event), requestLocale(event));
  if (!species) throw httpError(event, 404, 'errors.speciesNotFound');
  return species;
});
