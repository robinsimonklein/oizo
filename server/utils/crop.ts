import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { cameraTable, detectionTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { PREVIEW_IMAGE } from '../../shared/utils/share';
import type { Box } from '../../shared/utils/visit';
import { frigateEndpoint } from './frigate';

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

/**
 * The largest frame of an image in the proportions of a link's preview (`PREVIEW_IMAGE`), centered on the bird as far
 * as the image allows, or on the image without a box: platforms crop a wider image in its middle, and could cut it off.
 */
export const previewFrame = (box: Box | null, width: number, height: number) => {
  const ratio = PREVIEW_IMAGE.width / PREVIEW_IMAGE.height;
  const frameWidth = Math.min(width, Math.round(height * ratio));
  const frameHeight = Math.min(height, Math.round(width / ratio));
  const [x, y, w, h] = box ?? [0, 0, 1, 1];
  const clamp = (value: number, max: number) => Math.min(Math.max(Math.round(value), 0), max);
  return {
    left: clamp((x + w / 2) * width - frameWidth / 2, width - frameWidth),
    top: clamp((y + h / 2) * height - frameHeight / 2, height - frameHeight),
    width: frameWidth,
    height: frameHeight,
  };
};

/**
 * A detection's image framed for a link's preview: always `PREVIEW_IMAGE`'s size, so the page can announce it, and a
 * JPEG of good quality, which every platform reads, light enough for those that refuse heavy images.
 */
export const previewImage = async (image: Buffer, box: Box | null) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');

  return sharp(image)
    .extract(previewFrame(box, width, height))
    .resize(PREVIEW_IMAGE.width, PREVIEW_IMAGE.height, { fit: 'fill' })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
};

/** Height of a scene, as a share of the image's: the bird with what it is on, without the whole garden. */
const SCENE_SHARE = 0.65;
/** A scene's height in bird's longest sides: closer to a distant bird, never cutting one right in front of the camera. */
const SCENE_BIRDS = [1.5, 4] as const;

/**
 * The 4:3 frame that shows a bird in its surroundings, centered on it as far as the image allows. The same share of the
 * image for most birds, so that cards side by side show the same place at the same scale.
 */
export const sceneFrame = ([x, y, w, h]: Box, width: number, height: number) => {
  const bird = Math.max(w * width, h * height);
  const wanted = Math.min(Math.max(height * SCENE_SHARE, bird * SCENE_BIRDS[0]), bird * SCENE_BIRDS[1]);
  const frameHeight = Math.round(Math.min(height, (width * 3) / 4, Math.max(MIN_SIDE, wanted)));
  const frameWidth = Math.min(width, Math.round((frameHeight * 4) / 3));
  const clamp = (value: number, max: number) => Math.min(Math.max(Math.round(value), 0), max);
  return {
    left: clamp((x + w / 2) * width - frameWidth / 2, width - frameWidth),
    top: clamp((y + h / 2) * height - frameHeight / 2, height - frameHeight),
    width: frameWidth,
    height: frameHeight,
  };
};

/** A detection's image framed as a scene (`sceneFrame`), light enough for a card. */
export const sceneImage = async (image: Buffer, box: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');

  return sharp(image)
    .extract(sceneFrame(box, width, height))
    .resize({ width: 640, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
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

export const validBox = (box: Box) => box.every(value => value >= 0 && value <= 1) && box[2] > 0 && box[3] > 0;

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
export const RECORDING_MARGIN = 0.3;

/**
 * Shifts tried, in milliseconds, to find the snapshot's frame in the recording. The recording's clock and the detection
 * stream's are not quite the same: the frame Frigate gives at the snapshot's time is often half a second later, enough
 * for a bird to have moved out of its box.
 */
const SHIFTS = [0, -500, -1000];
/** Tried next when none of the shifts above shows the bird: half a second is enough for it to hop or fly off. */
const HALF_SHIFTS = [-250, -750];
/** Likeness of the bird's surroundings in the recording and in the snapshot above which they are the same frame. */
const SAME_FRAME = 0.95;
/** Above this, no need to try another shift. */
const CLEARLY_SAME = 0.98;
/**
 * Share of the colors of the bird's box found again in the recording above which the bird is still there. Measured on a
 * feeder camera, rain drops on the lens included: 0.95 to 0.98 when it is, even moved a little, 0.54 to 0.88 when it is
 * gone.
 */
export const SAME_BIRD = 0.92;

// The shift found last for each camera, in milliseconds.
const recordingShifts = new Map<number, number>();
export const resetRecordingShifts = () => recordingShifts.clear();

/** Side of the square two frames are compared on: around the bird, in grey, brought to a small size. */
export const PATCH = 32;

/** The pixels of such a square, normalized: neither the brightness nor the contrast counts. */
export const greyPatch = (pixels: Uint8Array) => {
  const values = Array.from(pixels);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
  return values.map(value => (value - mean) / deviation);
};

/** How alike two squares are: 1 for the same, around 0 for unrelated. */
export const patchLikeness = (a: number[], b: number[]) =>
  a.reduce((sum, value, index) => sum + value * b[index]!, 0) / a.length;

/** The square around a box of an image, to compare it with another frame. */
export const patchOf = async (image: Buffer, box: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');
  const pixels = await sharp(image)
    .extract(squareAround(box, width, height))
    .greyscale()
    .resize(PATCH, PATCH, { fit: 'fill' })
    .raw()
    .toBuffer();
  return greyPatch(pixels);
};

/** How alike two frames are around a box: 1 for the same, around 0 for unrelated. Exported for tests. */
export const likeness = async (a: Buffer, b: Buffer, box: Box) =>
  patchLikeness(...(await Promise.all([patchOf(a, box), patchOf(b, box)])));

// The colors inside the box, in a few levels per channel: the share of its pixels in each cell.
const LEVELS = 6;
const colorsOf = async (image: Buffer, [x, y, w, h]: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');
  const left = Math.min(Math.floor(x * width), width - 1);
  const top = Math.min(Math.floor(y * height), height - 1);
  const pixels = await sharp(image)
    .extract({
      left,
      top,
      width: Math.max(1, Math.min(Math.round(w * width), width - left)),
      height: Math.max(1, Math.min(Math.round(h * height), height - top)),
    })
    .resize(PATCH * 2, PATCH * 2, { fit: 'fill' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  // Each pixel shared between the two nearest levels of each channel: a flat color near the edge of a level, a little
  // brighter in one frame, does not change cell.
  const levels = (value: number) => {
    const position = (value * (LEVELS - 1)) / 255;
    const low = Math.min(Math.floor(position), LEVELS - 2);
    return [
      [low, low + 1 - position],
      [low + 1, position - low],
    ] as const;
  };
  const shares = new Array<number>(LEVELS ** 3).fill(0);
  const weight = 3 / pixels.length;
  for (let i = 0; i < pixels.length; i += 3) {
    const [red, green, blue] = [levels(pixels[i]!), levels(pixels[i + 1]!), levels(pixels[i + 2]!)];
    for (const [r, wr] of red)
      for (const [g, wg] of green)
        for (const [b, wb] of blue) shares[(r * LEVELS + g) * LEVELS + b]! += wr * wg * wb * weight;
  }
  return shares;
};

/**
 * Share of the colors of a box in one frame found again in the other, from 0 to 1: whether the bird is still in it,
 * wherever it moved within it. The likeness around the box cannot tell: the background, which does not move, makes
 * most of it, and a bird gone from a frame (blurred in flight, as bright as the grass behind it) can leave it above
 * 0.99. Its colors are missing. Exported for tests.
 */
export const colorLikeness = async (a: Buffer, b: Buffer, box: Box) => {
  const [first, second] = await Promise.all([colorsOf(a, box), colorsOf(b, box)]);
  return first.reduce((sum, share, index) => sum + Math.min(share, second[index]!), 0);
};

/**
 * The recording frame that is the snapshot's, at the record stream's resolution (often several times the detection
 * stream's): the frames around the snapshot's time are compared with the snapshot, around the bird and on the bird's
 * own colors. `undefined` when none is: the snapshot will do.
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
  // The shift found last for the camera first: it usually still holds, and one frame is enough.
  const shifts = [...new Set([...(known === undefined ? [] : [known]), ...SHIFTS])];
  const rounds = [shifts, HALF_SHIFTS.filter(shift => !shifts.includes(shift))];
  let best: { shift: number; image: Buffer; score: number } | undefined;
  search: for (const round of rounds) {
    for (const shift of round) {
      // Extracting a frame from a recording can take a while: without it, the snapshot will do.
      const response = await fetch(
        frigateEndpoint(frigateUrl, recordingPath(camera.name, snapshotAt.getTime() + shift)),
        { signal: AbortSignal.timeout(Math.min(timeout, 15_000)) },
      ).catch(() => null);
      // A frame that cannot be had ends the search: one found before still counts.
      if (!response?.ok) break search;
      const image = Buffer.from(await response.arrayBuffer());
      const score = await likeness(snapshot, image, box).catch(() => -1);
      if (score < SAME_FRAME) continue;
      // The same place, but the bird may have left it.
      if ((await colorLikeness(snapshot, image, box).catch(() => 0)) < SAME_BIRD) continue;
      if (!best || score > best.score) best = { shift, image, score };
      if (score >= CLEARLY_SAME) break search;
    }
    if (best) break;
  }
  if (!best) return undefined;
  recordingShifts.set(camera.id, best.shift);
  return best.image;
};

// The clean copy that answered last: Frigate's version does not change between two detections.
let cleanCopy: string | undefined;

/**
 * Where a detection's bird is seen best: `recording` is the recording's frame that matches the snapshot, `snapshot` the
 * clean snapshot, `unchecked` the recording at the snapshot's time when there is no clean snapshot (the bird may have
 * moved).
 */
export type BirdSource = 'recording' | 'snapshot' | 'unchecked';

/**
 * Cuts a detection's bird out of the best frame Frigate has: the recording's frame that matches the snapshot when
 * Frigate gives the snapshot's time (Frigate 0.17 and later) and keeps recordings, otherwise the clean snapshot. A frame
 * `cut` cannot read gives way to the next one. `null` when Frigate cannot be reached, otherwise its failed response (a
 * 404 means it no longer has the event's images).
 */
const cutBird = async <T>(
  frigateUrl: string,
  detection: { id: string; cameraId: number },
  frame: Frame,
  timeout: number,
  cut: (_image: Buffer, _source: BirdSource) => Promise<T>,
): Promise<T | Response | null> => {
  const get = (path: string, limit = timeout) =>
    fetch(frigateEndpoint(frigateUrl, path), { signal: AbortSignal.timeout(limit) }).catch(() => null);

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
        if (recording) return await cut(recording, 'recording');
      }
      const result = await cut(snapshot, 'snapshot');
      if (!last) cleanCopy = path.slice(path.lastIndexOf('/') + 1);
      return result;
    } catch (error) {
      // An unreadable frame: the next source may do.
      if (last) throw error;
    }
  }

  // No clean snapshot: the recording at the snapshot's time, unchecked.
  if (camera && frame.snapshotAt) {
    const shift = recordingShifts.get(camera.id) ?? 0;
    const response = await get(
      recordingPath(camera.name, frame.snapshotAt.getTime() + shift),
      Math.min(timeout, 15_000),
    );
    if (response?.ok) return cut(Buffer.from(await response.arrayBuffer()), 'unchecked');
  }
  return failure;
};

/**
 * The image of a detection cropped on its bird (see `cutBird`, with a wider margin on an unchecked recording frame), or
 * Frigate's own crop without a box. `null` when Frigate cannot be reached, otherwise the response, whose body is
 * replaced by the crop. A 404 means Frigate no longer has the event's images.
 */
export const fetchBirdImage = async (
  frigateUrl: string,
  detection: { id: string; cameraId: number },
  frame: Frame | null,
  { height, timeout = 30_000 }: { height?: number; timeout?: number } = {},
) => {
  if (!frame) {
    return fetch(frigateEndpoint(frigateUrl, frigateCropPath(detection.id, height)), {
      signal: AbortSignal.timeout(timeout),
    }).catch(() => null);
  }
  return cutBird(
    frigateUrl,
    detection,
    frame,
    timeout,
    async (image, source) =>
      new Response(
        new Uint8Array(
          await cropToBox(image, frame.box, height, source === 'unchecked' ? RECORDING_MARGIN : undefined),
        ),
        { headers: { 'content-type': 'image/jpeg' } },
      ),
  );
};

/**
 * A detection's image framed for a link's preview (`previewImage`), from the best frame Frigate has (see `cutBird`): the
 * recording's is often several times larger than the snapshot. `null` or Frigate's failed response as for `cutBird`.
 */
export const fetchPreviewImage = (
  frigateUrl: string,
  detection: { id: string; cameraId: number },
  frame: Frame,
  timeout = 10_000,
) =>
  cutBird(frigateUrl, detection, frame, timeout, async (image, source) => ({
    data: await previewImage(image, frame.box),
    source,
  }));
