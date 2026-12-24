import { eq } from 'drizzle-orm';
import { defineHandler } from 'nitro/h3';
import type { SpeciesPhoto } from '../../../../shared/utils/species';
import { speciesTable } from '../../../database/schema';
import { speciesPhoto } from '../../../utils/species-photo';

/** Who took the species' reference photo, under which license, and its page on Commons; `null` without a photo. */
export default defineHandler(async (event): Promise<SpeciesPhoto | null> => {
  await requireSession(event);

  const id = await routeId(event);
  const species = useDrizzle().select().from(speciesTable).where(eq(speciesTable.id, id)).get();
  if (!species) throw httpError(event, 404, 'errors.speciesNotFound');
  return speciesPhoto(species.scientificName);
});
