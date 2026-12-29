import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { HTTPError, type H3Event } from 'nitro/h3';
import { useStorage } from 'nitro/storage';
import { VIDEO_TAIL } from '../../shared/utils/visit';
import type { detectionTable } from '../database/schema';
import { fetchBirdImage, fetchPreviewImage, previewImage, sceneImage } from './crop';
import { frigateEndpoint } from './frigate';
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
import { visitPreRoll } from './visit';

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

// Frigate's snapshot of a detection, as it is: without a box to find its bird in the recording.
const frigateSnapshot = async (id: string) => {
  const { frigateUrl } = getSettings();
  if (!frigateUrl) return null;
  const response = await fetch(frigateEndpoint(frigateUrl, `api/events/${encodeURIComponent(id)}/snapshot.jpg`), {
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
  return response?.ok ? Buffer.from(await response.arrayBuffer()) : null;
};

/** How long a link's preview waits for Frigate's recording before making do with the snapshot, in milliseconds. */
export const PREVIEW_WAIT = 4_000;

/**
 * A detection's image framed for a link's preview (`previewImage`). From the recording's frame while Frigate keeps it,
 * often several times larger than the snapshot: made once, then kept in the cache (`kept`). Otherwise from the clean
 * snapshot, the copied one or Frigate's, made again each time: the recording may be reachable the next time. `wait`
 * bounds how long Frigate is waited for (platforms do not wait long for a preview): a recording found later is still
 * kept for the next request.
 */
export const sharePreviewImage = async (
  detection: DetectionRow,
  { wait }: { wait?: number } = {},
): Promise<{ data: Buffer; kept: boolean } | null> => {
  const cache = useStorage('cache');
  const key = `images:previews:${detection.id}.jpg`;
  const cached = await cache.getItemRaw<Uint8Array>(key).catch(() => null);
  if (cached) return { data: Buffer.from(cached), kept: true };

  const { frigateUrl } = getSettings();
  const frame = detection.box && { box: detection.box, snapshotAt: detection.snapshotAt };
  // A photo taken from the recording was checked when it was: Frigate has no other to compare with.
  const fromFrigate =
    frigateUrl && frame && !detection.lastBox
      ? fetchPreviewImage(frigateUrl, detection, frame)
          .then(async fetched => {
            if (fetched && !(fetched instanceof Response) && fetched.source === 'recording')
              await cache.setItemRaw(key, fetched.data).catch(() => {});
            return fetched;
          })
          .catch(() => null)
      : null;
  const fetched =
    fromFrigate && (await (wait === undefined ? fromFrigate : Promise.race([fromFrigate, sleep(wait, null)])));
  if (fetched && !(fetched instanceof Response)) return { data: fetched.data, kept: fetched.source === 'recording' };

  // Frigate unreachable, slow or without the event any more: the copied snapshot.
  const path = detectionImagePath(detection.id, 'snapshot.jpg');
  const snapshot = fileExists(path) ? await readFile(path!) : await frigateSnapshot(detection.id);
  const data = snapshot && (await previewImage(snapshot, detection.box).catch(() => null));
  return data ? { data, kept: false } : null;
};

/** The image of a link's preview (see `sharePreviewImage`), in the private cache of a link's other images. */
export const servePreviewImage = async (detection: DetectionRow) => {
  const image = await sharePreviewImage(detection, { wait: PREVIEW_WAIT });
  if (!image) throw new HTTPError({ status: 404 });

  return new Response(new Uint8Array(image.data), {
    headers: {
      'content-type': 'image/jpeg',
      'cache-control': image.kept ? 'private, max-age=31536000, immutable' : 'private, max-age=3600',
    },
  });
};

/**
 * The bird in its surroundings, for a visit's card (see `sceneFrame`), from the copied snapshot, then kept in the cache;
 * from Frigate's while it is not copied yet. A 404 without a box: the card falls back on the crop.
 */
export const serveSceneImage = async (detection: DetectionRow) => {
  if (!detection.box) throw new HTTPError({ status: 404 });

  const path = detectionImagePath(detection.id, 'snapshot.jpg');
  const copied = fileExists(path);
  const cache = useStorage('cache');
  const key = `images:scenes:${detection.id}.webp`;
  let data = copied ? await cache.getItemRaw<Uint8Array>(key).catch(() => null) : null;
  if (!data) {
    const snapshot = copied ? await readFile(path!) : await frigateSnapshot(detection.id);
    data = snapshot && (await sceneImage(snapshot, detection.box).catch(() => null));
    if (!data) throw new HTTPError({ status: 404 });
    if (copied) await cache.setItemRaw(key, data).catch(() => {});
  }

  return new Response(new Uint8Array(data), {
    headers: {
      'content-type': 'image/webp',
      'cache-control': copied ? 'private, max-age=31536000, immutable' : 'private, max-age=3600',
    },
  });
};

// The HLS playlist and the segments it points to.
const VIDEO_FILE = /^[\w-]+\.(m3u8|mp4|m4s)$/;
const VIDEO_TYPES: Record<string, string> = {
  m3u8: 'application/vnd.apple.mpegurl',
  mp4: 'video/mp4',
  m4s: 'video/iso.segment',
};

/** A visit's video: `clip.mp4` copied into the application, or the HLS cut by Frigate from its recordings. */
export const serveVisitVideo = async (
  event: H3Event,
  visit: Parameters<typeof visitPreRoll>[0] & { id: number; startedAt: Date; endedAt: Date | null },
  file: string,
) => {
  if (file === 'clip.mp4') {
    const path = clipPath(visit.id);
    if (!fileExists(path)) throw new HTTPError({ status: 404 });
    return serveFile(path, 'video/mp4', event.req.headers.get('range'), 'private, max-age=3600');
  }

  const camera = visit.detections[0]?.camera.frigateName;
  // `export.mp4` is the video to keep, with its overlay: it has its own route, for signed-in accounts only.
  if (!camera || !VIDEO_FILE.test(file) || file === 'export.mp4') throw new HTTPError({ status: 404 });

  // As the visit's page is told (`visitVideo`), so that its marks fall where Frigate's cut shows them.
  const start = visit.startedAt.getTime() / 1000 - (await visitPreRoll(visit));
  const end = (visit.endedAt?.getTime() ?? Date.now()) / 1000 + VIDEO_TAIL;

  return relayFrigate(
    event,
    `vod/${encodeURIComponent(camera)}/start/${start}/end/${end}/${file}`,
    VIDEO_TYPES[file.split('.').at(-1)!]!,
    // The playlist of a visit in progress keeps growing.
    file.endsWith('.m3u8') ? 'no-store' : 'private, max-age=3600',
  );
};
