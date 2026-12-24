import { eq } from 'drizzle-orm';
import { defineHandler, getValidatedQuery, HTTPError } from 'nitro/h3';
import { z } from 'zod';
import { speciesTable } from '../../../database/schema';
import { PHOTO_SIZES, speciesPhotoFile } from '../../../utils/species-photo';

const querySchema = z.object({ size: z.enum(PHOTO_SIZES).default('small') });

/**
 * The species' reference photo (`?size=small` square for lists, `large` whole), as WebP. Downloaded from Commons the
 * first time, then served from the cache: 404 without one.
 */
export default defineHandler(async event => {
  await requireSession(event);

  const id = await routeId(event);
  const { size } = await getValidatedQuery(event, querySchema);
  const species = useDrizzle().select().from(speciesTable).where(eq(speciesTable.id, id)).get();
  const path = species && (await speciesPhotoFile(species.scientificName, size));
  if (!path) throw new HTTPError({ status: 404 });

  // The same address always gives the same photo, until the list of photos changes (a new version of the application).
  return serveFile(path, 'image/webp', null, 'private, max-age=604800');
});
