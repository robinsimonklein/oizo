import { defineHandler, getQuery } from 'nitro/h3';
import type { Visit } from '../../shared/utils/visit';

/**
 * The latest visits, from the most recent to the oldest. `since` (ISO date): those since that moment;
 * `species` (identifier): those of a species; `site`: those of a site; `review=1`: those to review;
 * `favorite=1`: favorites.
 */
export default defineHandler(async (event): Promise<Visit[]> => {
  await requireSession(event);

  const query = getQuery(event);
  // The time comes from the browser: only it knows when "today" starts.
  const since = new Date(String(query.since ?? ''));

  return findVisits(
    {
      since: Number.isNaN(since.getTime()) ? undefined : since,
      speciesId: Number(query.species) || undefined,
      siteId: siteParam(query),
      toReview: query.review === '1',
      favorite: query.favorite === '1',
    },
    requestLocale(event),
  );
});
