import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { VIDEO_PADDING } from '../../../../../shared/utils/visit';
import { clipPath, fileExists, serveFile } from '../../../../utils/media-store';

// The HLS playlist and the segments it points to.
const FILE = /^[\w-]+\.(m3u8|mp4|m4s)$/;
const TYPES: Record<string, string> = {
  m3u8: 'application/vnd.apple.mpegurl',
  mp4: 'video/mp4',
  m4s: 'video/iso.segment',
};

/** A visit's video: `clip.mp4` copied into the application, or the HLS cut by Frigate from its recordings. */
export default defineHandler(async event => {
  await requireSession(event);

  const file = getRouterParam(event, 'file') ?? '';
  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: Number(getRouterParam(event, 'id')) || 0 },
    with: { detections: { with: { camera: true } } },
  });
  if (visit && file === 'clip.mp4') {
    const path = clipPath(visit.id);
    if (!fileExists(path)) throw new HTTPError({ status: 404 });
    return serveFile(path, 'video/mp4', event.req.headers.get('range'), 'private, max-age=3600');
  }

  const camera = visit?.detections[0]?.camera.frigateName;
  if (!visit || !camera || !FILE.test(file)) throw new HTTPError({ status: 404 });

  const start = visit.startedAt.getTime() / 1000 - VIDEO_PADDING;
  const end = (visit.endedAt?.getTime() ?? Date.now()) / 1000 + VIDEO_PADDING;

  return relayFrigate(
    event,
    `vod/${encodeURIComponent(camera)}/start/${start}/end/${end}/${file}`,
    TYPES[file.split('.').at(-1)!]!,
    // The playlist of a visit in progress keeps growing.
    file.endsWith('.m3u8') ? 'no-store' : 'private, max-age=3600',
  );
});
