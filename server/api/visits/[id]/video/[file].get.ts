import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { serveVisitVideo } from '../../../../utils/detection-media';

/** A visit's video: `clip.mp4` copied into the application, or the HLS cut by Frigate from its recordings. */
export default defineHandler(async event => {
  await requireSession(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: Number(getRouterParam(event, 'id')) || 0 },
    with: { detections: { with: { camera: true } } },
  });
  if (!visit) throw new HTTPError({ status: 404 });

  return serveVisitVideo(event, visit, getRouterParam(event, 'file') ?? '');
});
