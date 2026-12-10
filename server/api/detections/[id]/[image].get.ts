import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { isDetectionImage, serveDetectionImage } from '../../../utils/detection-media';

/** The image copied into the application, otherwise Frigate's (not copied yet, or copy impossible). */
export default defineHandler(async event => {
  await requireSession(event);

  const image = getRouterParam(event, 'image') ?? '';
  // Only known detections are relayed: the identifier never comes as is from the request.
  const detection = await useDrizzle().query.detectionTable.findFirst({
    where: { id: getRouterParam(event, 'id') ?? '' },
  });
  if (!detection || !isDetectionImage(image)) throw new HTTPError({ status: 404 });

  return serveDetectionImage(event, detection, image);
});
