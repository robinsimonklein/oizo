import { defineHandler, HTTPError } from 'nitro/h3';

/** An image of a detection shown by a link (`?w=` and `?f=` as for `/api/detections/…`). */
export default defineHandler(async event => {
  const image = await routeName(event, 'image');
  // Not an image's name: the link is not even looked up.
  const detection = isDetectionImage(image) && (await routeShareDetection(event));
  if (!detection || !isDetectionImage(image)) throw new HTTPError({ status: 404 });

  return serveDetectionImage(event, detection, image);
});
