import { defineHandler, HTTPError } from 'nitro/h3';

/** The image of a detection shown by a link, framed for the link's preview (`og:image`). */
export default defineHandler(async event => {
  const detection = await routeShareDetection(event);
  if (!detection) throw new HTTPError({ status: 404 });

  return servePreviewImage(detection);
});
