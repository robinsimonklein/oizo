import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import type { Place } from '../../shared/utils/site';
import { searchPlaces } from '../utils/places';

/** Towns and addresses matching `q`, to place a site on the map. */
const querySchema = z.object({ q: z.string().trim().min(2).max(120) });

export default defineHandler(async (event): Promise<Place[]> => {
  await requireAdmin(event);

  const { q } = await getValidatedQuery(event, querySchema);
  try {
    return await searchPlaces(q, requestLocale(event));
  } catch {
    throw httpError(event, 502, 'errors.placesUnavailable');
  }
});
