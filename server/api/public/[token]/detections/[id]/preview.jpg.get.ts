import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { servePreviewImage } from '../../../../../utils/detection-media';
import { findActiveShare, shareDetection } from '../../../../../utils/share';

/** The image of a detection shown by a link, framed for the link's preview (`og:image`). */
export default defineHandler(async event => {
  const share = await findActiveShare(getRouterParam(event, 'token') ?? '');
  const detection = share && (await shareDetection(share, getRouterParam(event, 'id') ?? ''));
  if (!detection) throw new HTTPError({ status: 404 });

  return servePreviewImage(detection);
});
