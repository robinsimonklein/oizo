import { defineHandler } from 'nitro/h3';

/** What can be sent to iNaturalist from a visit, and what was sent already. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return inaturalistVisit(event, await routeId(event));
});
