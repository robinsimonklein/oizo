import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { serveVisitVideo } from '../../../../../../utils/detection-media';
import { findActiveShare, shareVisit } from '../../../../../../utils/share';

/** The video of a visit shown by a link. */
export default defineHandler(async event => {
  const share = await findActiveShare(getRouterParam(event, 'token') ?? '');
  const visit = share && (await shareVisit(share, Number(getRouterParam(event, 'id')) || 0));
  if (!visit) throw new HTTPError({ status: 404 });

  return serveVisitVideo(event, visit, getRouterParam(event, 'file') ?? '');
});
