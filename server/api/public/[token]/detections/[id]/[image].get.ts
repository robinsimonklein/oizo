import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { isDetectionImage, serveDetectionImage } from '../../../../../utils/detection-media';
import { findActiveShare, shareDetection } from '../../../../../utils/share';

/** An image of a detection shown by a link (`?w=` and `?f=` as for `/api/detections/…`). */
export default defineHandler(async event => {
  const image = getRouterParam(event, 'image') ?? '';
  const share = isDetectionImage(image) && (await findActiveShare(getRouterParam(event, 'token') ?? ''));
  const detection = share && (await shareDetection(share, getRouterParam(event, 'id') ?? ''));
  if (!detection || !isDetectionImage(image)) throw new HTTPError({ status: 404 });

  return serveDetectionImage(event, detection, image);
});
