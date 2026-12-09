import { eq } from 'drizzle-orm';
import { defineHandler, getQuery, getRouterParam } from 'nitro/h3';
import type { SpeciesExtras } from '../../../../shared/utils/species';
import { speciesTable } from '../../../database/schema';
import { speciesHabits } from '../../../utils/seen-species';
import { speciesInfo, speciesTraits } from '../../../utils/species-info';

/** The detail view's extra: open sources (slow the first time) and habits at home. */
export default defineHandler(async (event): Promise<SpeciesExtras> => {
  await requireSession(event);

  const id = Number(getRouterParam(event, 'id')) || 0;
  const species = useDrizzle().select().from(speciesTable).where(eq(speciesTable.id, id)).get();
  if (!species) throw httpError(event, 404, 'errors.speciesNotFound');

  const [info, habits] = await Promise.all([
    speciesInfo(id, requestLocale(event)),
    speciesHabits(id, siteParam(getQuery(event))),
  ]);
  return { info, traits: speciesTraits(species.englishName), habits };
});
