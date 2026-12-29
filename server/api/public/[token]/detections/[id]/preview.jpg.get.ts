import { defineHandler, HTTPError } from 'nitro/h3';
import { servePreviewImage } from '../../../../../utils/detection-media';
import { routeShareDetection } from '../../../../../utils/share-route';

/** The image of a detection shown by a link, framed for the link's preview (`og:image`). */
export default defineHandler(async event => {
  const detection = await routeShareDetection(event);
  if (!detection) throw new HTTPError({ status: 404 });

  return servePreviewImage(detection);
});
