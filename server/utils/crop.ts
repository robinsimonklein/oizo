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

/** The clean copies of a detection's snapshot, best first: `snapshot-clean.webp` since Frigate 0.17, `snapshot-clean.png`
 * before; the last resort is the snapshot without overlays, which Frigate 0.16 and earlier only honor while the event is
 * in progress. */
export const cleanSources = (id: string) => {
  const event = `api/events/${encodeURIComponent(id)}`;
  return [`${event}/snapshot-clean.webp`, `${event}/snapshot-clean.png`, `${event}/snapshot.jpg?bbox=0&timestamp=0`];
};

/** A camera's recording frame at a time, in seconds. */
export const recordingPath = (camera: string, at: number) =>
  `api/${encodeURIComponent(camera)}/recordings/${Math.round(at) / 1000}/snapshot.jpg`;

/** Wider margin on a recording frame that could not be checked: the bird may have moved since the snapshot. */
const RECORDING_MARGIN = 0.3;

/**
 * Shifts tried, in milliseconds, to find the snapshot's frame in the recording. The recording's clock and the detection
 * stream's are not quite the same: the frame Frigate gives at the snapshot's time is often half a second later, enough
 * for a bird to have moved out of its box.
 */
const SHIFTS = [0, -500, -1000, -250, -750, 500];
/** Recording frames fetched at most to find the snapshot's: the shift found last for the camera is tried first. */
const MAX_SHIFT_TRIES = 3;
/** Likeness of the bird's surroundings in the recording and in the snapshot above which they are the same frame. */
const SAME_FRAME = 0.95;
/** Above this, no need to try another shift. */
const CLEARLY_SAME = 0.98;

// The shift found last for each camera, in milliseconds.
const recordingShifts = new Map<number, number>();
/** The shift between a camera's recording and its detection stream, once it has been measured. */
export const recordingShift = (cameraId: number) => recordingShifts.get(cameraId);
export const resetRecordingShifts = () => recordingShifts.clear();

// The square around the bird, in grey, brought to a small size and normalized: two frames are compared on it.
const PATCH = 32;
const patchOf = async (image: Buffer, box: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');
  const pixels = await sharp(image)
    .extract(squareAround(box, width, height))
    .greyscale()
    .resize(PATCH, PATCH, { fit: 'fill' })
    .raw()
    .toBuffer();
  const values = Array.from(pixels);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
  return values.map(value => (value - mean) / deviation);
};

/** How alike two frames are around a box: 1 for the same, around 0 for unrelated. Exported for tests. */
export const likeness = async (a: Buffer, b: Buffer, box: Box) => {
  const [first, second] = await Promise.all([patchOf(a, box), patchOf(b, box)]);
  return first.reduce((sum, value, index) => sum + value * second[index]!, 0) / first.length;
};

/**
 * The recording frame that is the snapshot's, at the record stream's resolution (often several times the detection
 * stream's): the frames around the snapshot's time are compared with the snapshot around the bird. `undefined` when
 * none is: the snapshot will do.
 */
const matchingRecording = async (
  frigateUrl: string,
  camera: { id: number; name: string },
  snapshotAt: Date,
  snapshot: Buffer,
  box: Box,
  timeout: number,
) => {
  const known = recordingShifts.get(camera.id);
  const shifts = [...new Set([...(known === undefined ? [] : [known]), ...SHIFTS])].slice(0, MAX_SHIFT_TRIES);
  let best: { shift: number; image: Buffer; score: number } | undefined;
  for (const shift of shifts) {
    // Extracting a frame from a recording can take a while: without it, the snapshot will do.
    const response = await fetch(
      frigateEndpoint(frigateUrl, recordingPath(camera.name, snapshotAt.getTime() + shift)),
      {
        signal: AbortSignal.timeout(Math.min(timeout, 15_000)),
      },
    ).catch(() => null);
    if (!response?.ok) return undefined;
    const image = Buffer.from(await response.arrayBuffer());
    const score = await likeness(snapshot, image, box).catch(() => -1);
    if (!best || score > best.score) best = { shift, image, score };
    if (score >= CLEARLY_SAME) break;
  }
  if (!best || best.score < SAME_FRAME) return undefined;
  recordingShifts.set(camera.id, best.shift);
  return best.image;
};

// The clean copy that answered last: Frigate's version does not change between two detections.
let cleanCopy: string | undefined;

/**
 * The image of a detection cropped on its bird, or Frigate's own crop without a box. The bird is cropped from the
 * recording's frame that matches the snapshot when Frigate gives the snapshot's time (Frigate 0.17 and later) and keeps
 * recordings, otherwise from the clean snapshot. `null` when Frigate cannot be reached, otherwise the response, whose
 * body is replaced by the crop. A 404 means Frigate no longer has the event's images.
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
  const crop = async (image: Buffer, margin?: number) =>
    new Response(new Uint8Array(await cropToBox(image, frame.box, height, margin)), {
      headers: { 'content-type': 'image/jpeg' },
    });

  const row = frame.snapshotAt
    ? useDrizzle().select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get()
    : undefined;
  const camera = row && { id: row.id, name: row.frigateName };

  // The clean copy that answered last first.
  const sources = cleanSources(detection.id);
  const known = sources.findIndex(path => cleanCopy && path.endsWith(`/${cleanCopy}`));
  if (known > 0) sources.unshift(...sources.splice(known, 1));

  let failure: Response | null = null;
  for (const [index, path] of sources.entries()) {
    const response = await get(path);
    if (!response) return null;
    const last = index === sources.length - 1;
    if (!response.ok) {
      failure = response;
      continue;
    }

    const snapshot = Buffer.from(await response.arrayBuffer());
    try {
      if (camera && frame.snapshotAt) {
        const recording = await matchingRecording(frigateUrl, camera, frame.snapshotAt, snapshot, frame.box, timeout);
        if (recording) return await crop(recording);
      }
      const result = await crop(snapshot);
      if (!last) cleanCopy = path.slice(path.lastIndexOf('/') + 1);
      return result;
    } catch (error) {
      // An unreadable frame: the next source may do.
      if (last) throw error;
    }
  }

  // No clean snapshot: the recording at the snapshot's time, unchecked, with a wider margin.
  if (camera && frame.snapshotAt) {
    const shift = recordingShifts.get(camera.id) ?? 0;
    const response = await get(
      recordingPath(camera.name, frame.snapshotAt.getTime() + shift),
      Math.min(timeout, 15_000),
    );
    if (response?.ok) return crop(Buffer.from(await response.arrayBuffer()), RECORDING_MARGIN);
  }
  return failure;
};

/** A point of a bird's track: the bottom middle of its box, relative to the image, and when it was there. */
export type PathPoint = { x: number; y: number; at: number };

/** Below this length, a detection is identified on its snapshot alone: the other frames would show the same pose. */
const MIN_TRACK = 4_000;
/** Other frames of the track identified alongside the snapshot. */
const EXTRA_VIEWS = 3;
/** An extra frame this close to the snapshot would add nothing. */
const NEAR_SNAPSHOT = 1_500;

/**
 * Other moments of a detection, with where its bird was, to identify it on several images rather than one: evenly
 * spread over the track, away from the snapshot. Frigate only adds a point to the track when the bird moves, so the
 * bird is where it was last seen: at the latest of the track's points and the snapshot before that moment. The box
 * keeps the snapshot's size, set on that position. Without a track, the bird may have moved anywhere: no extra frame.
 */
export const extraMoments = (
  box: Box,
  snapshotAt: number,
  path: PathPoint[],
  start: number,
  end: number,
  count = EXTRA_VIEWS,
) => {
  if (end - start < MIN_TRACK || !path.length) return [];
  const [, , width, height] = box;
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0));

  return Array.from({ length: count }, (_, index) => start + ((end - start) * (index + 1)) / (count + 1))
    .filter(at => Math.abs(at - snapshotAt) >= NEAR_SNAPSHOT)
    .flatMap(at => {
      const point = path.filter(item => item.at <= at).at(-1);
      if (!point) return [];
      if (point.at <= snapshotAt && snapshotAt <= at) return [{ at, box }];
      return [
        {
          at,
          box: [clamp(point.x - width / 2, 1 - width), clamp(point.y - height, 1 - height), width, height] as Box,
        },
      ];
    });
};

const trackSchema = z.object({
  data: z
    .object({
      // Since Frigate 0.14: `[[x, y], time]`, the bottom middle of the box relative to the image, time in seconds.
      path_data: z.array(z.tuple([z.tuple([z.number(), z.number()]), z.number()])).nullish(),
    })
    .nullish(),
});

/** A detection's track, read from Frigate. Empty when Frigate does not give it. */
const fetchPath = async (frigateUrl: string, id: string): Promise<PathPoint[]> => {
  const url = frigateEndpoint(frigateUrl, `api/events/${encodeURIComponent(id)}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!response?.ok) return [];
  const event = trackSchema.safeParse(await response.json().catch(() => null));
  return (event.success ? (event.data.data?.path_data ?? []) : []).map(([[x, y], time]) => ({
    x,
    y,
    at: time * 1000,
  }));
};

/**
 * The bird cropped from the recording at other moments of its detection (see `extraMoments`), to identify it on several
 * images. Needs the snapshot's time (Frigate 0.17 and later), recordings, and the shift between the recording and the
 * detection stream measured on the camera (see `fetchBirdImage`): without it, the bird could be beside its box. A frame
 * that cannot be had is left out.
 */
export const extraViews = async (
  frigateUrl: string,
  detection: { id: string; cameraId: number; startedAt: Date; endedAt: Date | null },
  frame: Frame | null,
) => {
  const shift = recordingShift(detection.cameraId);
  if (!frame?.snapshotAt || !detection.endedAt || shift === undefined) return [];
  const start = detection.startedAt.getTime();
  const end = detection.endedAt.getTime();
  if (end - start < MIN_TRACK) return [];
  const camera = useDrizzle().select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get();
  if (!camera) return [];

  const moments = extraMoments(
    frame.box,
    frame.snapshotAt.getTime(),
    await fetchPath(frigateUrl, detection.id),
    start,
    end,
  );
  const views: Buffer[] = [];
  for (const { at, box } of moments) {
    const response = await fetch(frigateEndpoint(frigateUrl, recordingPath(camera.frigateName, at + shift)), {
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) continue;
    try {
      views.push(await cropToBox(Buffer.from(await response.arrayBuffer()), box, undefined, RECORDING_MARGIN));
    } catch {
      // An unreadable frame: the others will do.
    }
  }
  return views;
};
