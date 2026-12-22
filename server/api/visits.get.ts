import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import type { Visit } from '../../shared/utils/visit';

/**
 * The latest visits, from the most recent to the oldest. `since` (ISO date): those since that moment;
 * `species` (identifier): those of a species; `site`: those of a site; `review=1`: those to review;
 * `favorite=1`: favorites;
 * `limit`: at most that many (the species page's recent visits).
 */
const querySchema = z.object({
  // The time comes from the browser: only it knows when "today" starts.
  since: z.coerce.date().optional(),
  species: optionalIdSchema,
  site: optionalIdSchema,
  review: z.literal('1').optional(),
  favorite: z.literal('1').optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export default defineHandler(async (event): Promise<Visit[]> => {
  await requireSession(event);

  const query = await getValidatedQuery(event, querySchema);
  return findVisits(
    {
      since: query.since,
      speciesId: query.species,
      siteId: query.site,
      toReview: query.review === '1',
      favorite: query.favorite === '1',
      limit: query.limit,
    },
    requestLocale(event),
  );
});
