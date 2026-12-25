import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { MOST_VISITS, type Visit } from '../../shared/utils/visit';

/**
 * The latest visits, from the most recent to the oldest. `since` (ISO date): those since that moment; `before`: those
 * that began before that moment (the older ones of a list, or a day to go back to);
 * `species` (identifier): those of a species; `site`: those of a site; `review=1`: those to review;
 * `favorite=1`: the account's favorites;
 * `limit`: at most that many (the species page's recent visits, the visits list as it grows).
 */
const querySchema = z.object({
  // The time comes from the browser: only it knows when "today" starts.
  since: z.coerce.date().optional(),
  before: z.coerce.date().optional(),
  species: optionalIdSchema,
  site: optionalIdSchema,
  review: z.literal('1').optional(),
  favorite: z.literal('1').optional(),
  limit: z.coerce.number().int().min(1).max(MOST_VISITS).optional(),
});

export default defineHandler(async (event): Promise<Visit[]> => {
  const { user } = await requireSession(event);

  const query = await getValidatedQuery(event, querySchema);
  return findVisits(
    {
      since: query.since,
      before: query.before,
      speciesId: query.species,
      siteId: query.site,
      toReview: query.review === '1',
      userId: user.id,
      favorite: query.favorite === '1',
      limit: query.limit,
    },
    requestLocale(event),
  );
});
