import { relative } from 'node:path';
import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import {
  DETECTION_IMAGES,
  type DetectionImage,
  detectionImagePath,
  fileExists,
  serveFile,
} from '../../../utils/media-store';
import { fetchBirdImage } from '../../../utils/crop';
import { CROP_HEIGHT } from '../../../utils/media-copy';

// `crop.jpg`: the detection image cropped on the bird, to illustrate a species.
const IMAGES: Record<DetectionImage, { frigate: string; type: string }> = {
  'thumbnail.webp': { frigate: 'thumbnail.webp', type: 'image/webp' },
  'snapshot.jpg': { frigate: 'snapshot.jpg', type: 'image/jpeg' },
  'crop.jpg': { frigate: 'snapshot.jpg?crop=1&height=240', type: 'image/jpeg' },
};

/** The image copied into the application, otherwise Frigate's (not copied yet, or copy impossible). */
export default defineHandler(async event => {
  await requireSession(event);

  const image = getRouterParam(event, 'image') ?? '';
  // Only known detections are relayed: the identifier never comes as is from the request.
  const detection = await useDrizzle().query.detectionTable.findFirst({
    where: { id: getRouterParam(event, 'id') ?? '' },
  });
  if (!detection || !(DETECTION_IMAGES as readonly string[]).includes(image)) throw new HTTPError({ status: 404 });

  const { frigate, type } = IMAGES[image as DetectionImage];
  const path = detectionImagePath(detection.id, image as DetectionImage);
  // A copied image no longer changes: the browser can keep it for a long time.
  if (fileExists(path)) {
    const cache = 'private, max-age=31536000, immutable';
    // `?w=640&f=webp`: a smaller version, for lists and narrow screens. The original stays intact.
    const { searchParams } = event.url;
    const width = pickWidth(searchParams.get('w'));
    const format = pickFormat(searchParams.get('f'));
    if (width || format) {
      const resized = await resizeMedia(relative(mediaDir(), path!), width ?? 1280, format ?? 'webp').catch(() => null);
      if (resized)
        return new Response(resized.data, {
          headers: { 'content-type': `image/${resized.format}`, 'cache-control': cache },
        });
    }
    return serveFile(path!, type, null, cache);
  }

  // Cropped here on the bird's box once it is known, as when it is copied.
  const { frigateUrl } = getSettings();
  if (image === 'crop.jpg' && detection.box && frigateUrl) {
    const frame = { box: detection.box, snapshotAt: detection.snapshotAt };
    const response = await fetchBirdImage(frigateUrl, detection, frame, {
      height: CROP_HEIGHT,
      timeout: 10_000,
    }).catch(() => null);
    if (response?.ok) {
      response.headers.set('cache-control', 'private, max-age=3600');
      return response;
    }
  }

  return relayFrigate(
    event,
    `api/events/${encodeURIComponent(detection.id)}/${frigate}`,
    type,
    'private, max-age=3600',
  );
});
