import { defineHandler, getQuery } from 'nitro/h3';
import { z } from 'zod';
import { bestImage } from '../../utils/summary';

const querySchema = siteQuerySchema.extend({ from: z.coerce.date(), to: z.coerce.date() });

/** The best image of a period (`from` and `to`, ISO dates), for one site or all. */
export default defineHandler(async event => {
  await requireSession(event);

  const query = querySchema.safeParse(getQuery(event));
  if (!query.success) throw httpError(event, 400, 'errors.periodInvalid');

  return { image: bestImage(query.data.from, query.data.to, query.data.site) };
});
