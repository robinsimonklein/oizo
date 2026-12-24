import { asc } from 'drizzle-orm';
import { defineHandler } from 'nitro/h3';
import { speciesTable } from '../database/schema';
import { listSiteSpecies } from '../utils/site-species';
import { nameColumn } from '../utils/species';
import { speciesPhoto } from '../utils/species-photo';

/** All species for a correction, flagging those expected on the site (`?site=`) and those with a reference photo. */
export default defineHandler(async event => {
  await requireSession(event);

  const siteId = await siteQuery(event);
  const locale = requestLocale(event);
  const local = new Set(siteId ? listSiteSpecies(siteId, locale).flatMap(item => (item.allowed ? [item.id] : [])) : []);

  return useDrizzle()
    .select({ id: speciesTable.id, name: nameColumn(locale), scientificName: speciesTable.scientificName })
    .from(speciesTable)
    .orderBy(asc(nameColumn(locale)))
    .all()
    .map(item => ({ ...item, local: local.has(item.id), photo: !!speciesPhoto(item.scientificName) }));
});
