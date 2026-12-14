import { relative } from 'node:path';
import { HTTPError, type H3Event } from 'nitro/h3';
import { VIDEO_PADDING } from '../../shared/utils/visit';
import type { detectionTable } from '../database/schema';
import { fetchBirdImage } from './crop';
import { pickFormat, pickWidth, resizeMedia } from './image';
import { relayFrigate } from './media';
import {
  clipPath,
  DETECTION_IMAGES,
  type DetectionImage,
  detectionImagePath,
  fileExists,
  mediaDir,
  serveFile,
} from './media-store';
import { getSettings } from './settings';

type DetectionRow = typeof detectionTable.$inferSelect;

// `crop.jpg`: the detection image cropped on the bird, to illustrate a species.
const IMAGES: Record<DetectionImage, { frigate: string; type: string }> = {
  'thumbnail.webp': { frigate: 'thumbnail.webp', type: 'image/webp' },
  'snapshot.jpg': { frigate: 'snapshot.jpg', type: 'image/jpeg' },
  'crop.jpg': { frigate: 'snapshot.jpg?crop=1&height=240', type: 'image/jpeg' },
};

export const isDetectionImage = (image: string): image is DetectionImage =>
  (DETECTION_IMAGES as readonly string[]).includes(image);

/**
 * A detection's image: the one copied into the application, otherwise Frigate's (not copied yet, or copy impossible).
 * `?w=640&f=webp` asks for a smaller version of a copied image. `visibility` is that of the HTTP cache: `private` behind
 * the session, also for shared links (a revoked link must not stay in a shared cache).
 */
export const serveDetectionImage = async (event: H3Event, detection: DetectionRow, image: DetectionImage) => {
  const { frigate, type } = IMAGES[image];
  const path = detectionImagePath(detection.id, image);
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

  // Cropped here on the bird's box once it is known, as when it is copied: at the width asked (the crop is square), as
  // it is not resized from the cache yet.
  const { frigateUrl } = getSettings();
  if (image === 'crop.jpg' && detection.box && frigateUrl) {
    const frame = { box: detection.box, snapshotAt: detection.snapshotAt };
    const response = await fetchBirdImage(frigateUrl, detection, frame, {
      height: pickWidth(event.url.searchParams.get('w')) ?? undefined,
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
};

// The HLS playlist and the segments it points to.
const VIDEO_FILE = /^[\w-]+\.(m3u8|mp4|m4s)$/;
const VIDEO_TYPES: Record<string, string> = {
  m3u8: 'application/vnd.apple.mpegurl',
  mp4: 'video/mp4',
  m4s: 'video/iso.segment',
};

/** A visit's video: `clip.mp4` copied into the application, or the HLS cut by Frigate from its recordings. */
export const serveVisitVideo = (
  event: H3Event,
  visit: { id: number; startedAt: Date; endedAt: Date | null; detections: { camera: { frigateName: string } }[] },
  file: string,
) => {
  if (file === 'clip.mp4') {
    const path = clipPath(visit.id);
    if (!fileExists(path)) throw new HTTPError({ status: 404 });
    return serveFile(path, 'video/mp4', event.req.headers.get('range'), 'private, max-age=3600');
  }

  const camera = visit.detections[0]?.camera.frigateName;
  if (!camera || !VIDEO_FILE.test(file)) throw new HTTPError({ status: 404 });

  const start = visit.startedAt.getTime() / 1000 - VIDEO_PADDING;
  const end = (visit.endedAt?.getTime() ?? Date.now()) / 1000 + VIDEO_PADDING;

  return relayFrigate(
    event,
    `vod/${encodeURIComponent(camera)}/start/${start}/end/${end}/${file}`,
    VIDEO_TYPES[file.split('.').at(-1)!]!,
    // The playlist of a visit in progress keeps growing.
    file.endsWith('.m3u8') ? 'no-store' : 'private, max-age=3600',
  );
};
