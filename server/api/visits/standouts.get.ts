import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import type { Standout } from '../../../shared/utils/day';

/** The species new, back or rare in the visits since a moment (`since`, ISO date), on a `site` or all. */
const querySchema = z.object({ since: z.coerce.date(), site: optionalIdSchema });

export default defineHandler(async (event): Promise<Standout[]> => {
  await requireSession(event);
  const { since, site } = await getValidatedQuery(event, querySchema);
  return findStandouts(since, site);
});
