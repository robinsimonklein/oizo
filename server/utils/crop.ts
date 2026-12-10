import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { cameraTable, detectionTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import type { Box } from '../../shared/utils/visit';
import { frigateEndpoint } from './frigate';

export type { Box };

/** Margin kept around the bird on each side, as a share of its longest side: the model saw birds with some background. */
const MARGIN = 0.15;
/** Smallest crop, in pixels: below it, a tiny box would give the model too little to look at. */
const MIN_SIDE = 48;

/**
 * The square around a box, in pixels of an image of the given size. Frigate's own crop is at least 300 pixels wide,
 * which on a 640×360 detection stream is half the image: with several birds side by side, each would be identified on
 * the same picture. This one stays close to its bird.
 */
export const squareAround = ([x, y, w, h]: Box, width: number, height: number, margin = MARGIN) => {
  const side = Math.round(
    Math.min(width, height, Math.max(MIN_SIDE, Math.max(w * width, h * height) * (1 + 2 * margin))),
  );
  const clamp = (value: number, max: number) => Math.min(Math.max(Math.round(value), 0), Math.max(max, 0));
  return {
    left: clamp((x + w / 2) * width - side / 2, width - side),
    top: clamp((y + h / 2) * height - side / 2, height - side),
    width: side,
    height: side,
  };
};

/** Crops an image on a bird's box, as a JPEG, optionally brought down to a height. */
export const cropToBox = async (image: Buffer, box: Box, height?: number, margin?: number) => {
  const { width, height: imageHeight } = await sharp(image).metadata();
  if (!width || !imageHeight) throw new Error('Unreadable image');

  const cropped = sharp(image).extract(squareAround(box, width, imageHeight, margin));
  return (height ? cropped.resize({ height, withoutEnlargement: true }) : cropped).jpeg({ quality: 90 }).toBuffer();
};

const eventSchema = z.object({
  data: z
    .object({
      box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullish(),
      // Since Frigate 0.17: the time of the frame the snapshot (and its box) comes from, in seconds.
      snapshot_frame_time: z.number().nullish(),
    })
    .nullish(),
});

const validBox = (box: Box) => box.every(value => value >= 0 && value <= 1) && box[2] > 0 && box[3] > 0;

/** Where a bird is: its box in the snapshot, and the time of that frame when Frigate gives it. */
export type Frame = { box: Box; snapshotAt: Date | null };

/**
 * The bird's box in its snapshot (`data.box` of the event, the box at the snapshot's frame), and the time of that
 * frame, read from Frigate once, then kept with the detection. `undefined` when Frigate cannot be reached, `null` when
 * it gives no box.
 */
export const detectionFrame = async (
  frigateUrl: string,
  detection: { id: string; box: Box | null; snapshotAt: Date | null },
): Promise<Frame | null | undefined> => {
  if (detection.box) return { box: detection.box, snapshotAt: detection.snapshotAt };

  const url = frigateEndpoint(frigateUrl, `api/events/${encodeURIComponent(detection.id)}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!response) return undefined;
  if (!response.ok) return null;

  const event = eventSchema.safeParse(await response.json().catch(() => null));
  const data = event.success ? event.data.data : null;
  if (!data?.box || !validBox(data.box)) return null;

  const frame = {
    box: data.box,
    snapshotAt: data.snapshot_frame_time ? new Date(data.snapshot_frame_time * 1000) : null,
  };
  useDrizzle().update(detectionTable).set(frame).where(eq(detectionTable.id, detection.id)).run();
  return frame;
};

/** Frigate's own crop of a detection, for lack of a box: at least 300 pixels wide, it may hold other birds. */
export const frigateCropPath = (id: string, height?: number) =>
  `api/events/${encodeURIComponent(id)}/snapshot.jpg?${new URLSearchParams({ crop: '1', ...(height && { height: String(height) }) })}`;

/**
 * The full frames a bird can be cropped from, best first: the recording at the snapshot's time (the record stream's
 * resolution, often several times the detection stream's), then the clean snapshot at the detection stream's
 * resolution. The clean copy is `snapshot-clean.webp` since Frigate 0.17, `snapshot-clean.png` before; the last
 * resort is the snapshot without overlays, which Frigate 0.16 and earlier only honor while the event is in progress.
 */
export const frameSources = (id: string, camera: string | null, snapshotAt: Date | null) => {
  const event = `api/events/${encodeURIComponent(id)}`;
  return [
    ...(camera && snapshotAt
      ? [
          {
            path: `api/${encodeURIComponent(camera)}/recordings/${snapshotAt.getTime() / 1000}/snapshot.jpg`,
            recording: true,
          },
        ]
      : []),
    { path: `${event}/snapshot-clean.webp`, recording: false },
    { path: `${event}/snapshot-clean.png`, recording: false },
    { path: `${event}/snapshot.jpg?bbox=0&timestamp=0`, recording: false },
  ];
};

/** Wider margin on a recording frame: it may be a few frames away from the snapshot, and the bird may have moved. */
const RECORDING_MARGIN = 0.3;

// The clean copy that answered last: Frigate's version does not change between two detections.
let cleanCopy: string | undefined;
const cleanCopyOf = (id: string) => cleanCopy && `api/events/${encodeURIComponent(id)}/${cleanCopy}`;

/**
 * The image of a detection cropped on its bird, from the best full frame Frigate still has (see `frameSources`), or
 * Frigate's own crop without a box. `null` when Frigate cannot be reached, otherwise the response, whose body is
 * replaced by the crop. A 404 means Frigate no longer has the event's images.
 */
export const fetchBirdImage = async (
  frigateUrl: string,
  detection: { id: string; cameraId: number },
  frame: Frame | null,
  { height, timeout = 30_000 }: { height?: number; timeout?: number } = {},
) => {
  const get = (path: string, limit = timeout) =>
    fetch(frigateEndpoint(frigateUrl, path), { signal: AbortSignal.timeout(limit) }).catch(() => null);
  if (!frame) return get(frigateCropPath(detection.id, height));

  const camera = frame.snapshotAt
    ? (useDrizzle().select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get()?.frigateName ?? null)
    : null;
  const sources = frameSources(detection.id, camera, frame.snapshotAt);
  // The clean copy that answered last first, right after the recording.
  const known = sources.findIndex(source => !source.recording && source.path === cleanCopyOf(detection.id));
  if (known > 0) sources.splice(Number(sources[0]!.recording), 0, ...sources.splice(known, 1));

  let response: Response | null = null;
  for (const [index, source] of sources.entries()) {
    // Extracting a frame from a recording can take a while: without it, the snapshot will do.
    response = await get(source.path, source.recording ? Math.min(timeout, 15_000) : timeout);
    if (!response && source.recording) continue;
    if (!response) return null;
    const last = index === sources.length - 1;
    if (!response.ok && !last) continue;
    if (!response.ok) return response;

    try {
      const image = Buffer.from(await response.arrayBuffer());
      const crop = await cropToBox(image, frame.box, height, source.recording ? RECORDING_MARGIN : undefined);
      if (!source.recording && !last) cleanCopy = source.path.slice(source.path.lastIndexOf('/') + 1);
      return new Response(new Uint8Array(crop), { headers: { 'content-type': 'image/jpeg' } });
    } catch (error) {
      // An unreadable frame: the next source may do.
      if (last) throw error;
    }
  }
  return response;
};
