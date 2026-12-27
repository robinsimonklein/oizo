import { eq } from 'drizzle-orm';
import { defineHandler, HTTPError } from 'nitro/h3';
import type { SpeciesRange } from '../../../../shared/utils/species';
import { speciesTable } from '../../../database/schema';
import { speciesTraits } from '../../../utils/species-info';
import { speciesRange } from '../../../utils/species-range';

/** Where the species lives in the world. Slow the first time, the range being downloaded. */
export default defineHandler(async (event): Promise<SpeciesRange> => {
  await requireSession(event);

  const id = await routeId(event);
  const species = useDrizzle().select().from(speciesTable).where(eq(speciesTable.id, id)).get();
  const range = species && (await speciesRange(species.scientificName));
  if (!range) throw new HTTPError({ status: 404, headers: { 'cache-control': 'no-store' } });
  // A range that spans continents is given with the seas between them, where a sparrow does not live.
  const habitat = speciesTraits(species.englishName)?.habitat;
  return { ...range, atSea: habitat === 'Marine' || habitat === 'Coastal' };
});
