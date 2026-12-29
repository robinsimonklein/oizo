import { defineHandler, HTTPError } from 'nitro/h3';

/** The video of a visit shown by a link. */
export default defineHandler(async event => {
  const found = await routeShareVisit(event);
  if (!found) throw new HTTPError({ status: 404 });

  return serveVisitVideo(event, found.visit, await routeName(event, 'file'));
});
