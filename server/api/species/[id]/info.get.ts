import { eq } from 'drizzle-orm';
import { defineHandler } from 'nitro/h3';
import type { SpeciesExtras } from '../../../../shared/utils/species';
import { speciesTable } from '../../../database/schema';
import { speciesInfo, speciesTraits } from '../../../utils/species-info';
import { speciesPhoto } from '../../../utils/species-photo';

/** The detail view's extra: open sources (slow the first time). */
export default defineHandler(async (event): Promise<SpeciesExtras> => {
  await requireSession(event);

  const id = await routeId(event);
  const species = useDrizzle().select().from(speciesTable).where(eq(speciesTable.id, id)).get();
  if (!species) throw httpError(event, 404, 'errors.speciesNotFound');

  return {
    info: await speciesInfo(id, requestLocale(event)),
    traits: speciesTraits(species.englishName),
    photo: speciesPhoto(species.scientificName),
  };
});
