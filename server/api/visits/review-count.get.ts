import { defineHandler } from 'nitro/h3';

/** How many visits are left to review, on a site or on all: the number next to "Visits" in the navigation. */
export default defineHandler(async event => {
  await requireSession(event);
  const visits = await findVisits({ toReview: true, siteId: await siteQuery(event) });
  return { count: visits.length };
});
