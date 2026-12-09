import { defineHandler, getQuery, getRouterParam } from 'nitro/h3';

export default defineHandler(async event => {
  await requireSession(event);

  const species = findSeenSpecies(
    Number(getRouterParam(event, 'id')) || 0,
    siteParam(getQuery(event)),
    requestLocale(event),
  );
  if (!species) throw httpError(event, 404, 'errors.speciesNotFound');
  return species;
});
