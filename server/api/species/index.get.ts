import { defineHandler } from 'nitro/h3';

/** The notebook: the species that have already visited. */
export default defineHandler(async event => {
  await requireSession(event);
  return listSeenSpecies(undefined, await siteQuery(event), requestLocale(event));
});
