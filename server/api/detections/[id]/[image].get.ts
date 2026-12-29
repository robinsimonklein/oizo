import { defineHandler, HTTPError } from 'nitro/h3';
import { isDetectionImage, serveDetectionImage } from '../../../utils/detection-media';

/** The image copied into the application, otherwise Frigate's (not copied yet, or copy impossible). */
export default defineHandler(async event => {
  await requireSession(event);

  const image = await routeName(event, 'image');
  // Only known detections are relayed: the identifier never comes as is from the request.
  const detection = await useDrizzle().query.detectionTable.findFirst({
    where: { id: await routeName(event, 'id') },
  });
  if (!detection || !isDetectionImage(image)) throw new HTTPError({ status: 404 });

  return serveDetectionImage(event, detection, image);
});
