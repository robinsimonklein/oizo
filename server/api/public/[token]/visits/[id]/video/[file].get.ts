import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { serveVisitVideo } from '../../../../../../utils/detection-media';
import { routeShareVisit } from '../../../../../../utils/share-route';

/** The video of a visit shown by a link. */
export default defineHandler(async event => {
  const found = await routeShareVisit(event);
  if (!found) throw new HTTPError({ status: 404 });

  return serveVisitVideo(event, found.visit, getRouterParam(event, 'file') ?? '');
});
