import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { cameraTable, detectionTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import type { Box } from '../../shared/utils/visit';
import { frigateGet } from './frigate';
import { cropToBox, previewImage, surroundings, validBox } from './crop';
import { colorLikeness, likeness } from './image-likeness';

// A bird's image as Frigate has it: where the bird is, and the frame to cut it from (the snapshot, or the recording
// at its resolution when it shows the same moment).

const eventSchema = z.object({
  data: z
    .object({
      box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullish(),
      // Since Frigate 0.17: the time of the frame the snapshot (and its box) comes from, in seconds.
      snapshot_frame_time: z.number().nullish(),
    })
    .nullish(),
});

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

  const response = await frigateGet(frigateUrl, `api/events/${encodeURIComponent(detection.id)}`);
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
      const response = await frigateGet(
        frigateUrl,
        recordingPath(camera.name, snapshotAt.getTime() + shift),
        Math.min(timeout, 15_000),
      );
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
  const get = (path: string, limit = timeout) => frigateGet(frigateUrl, path, limit);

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
    return frigateGet(frigateUrl, frigateCropPath(detection.id, height), timeout);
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

/** Margin of the close photo of an observation: people judge the whole bird, tail and bill included. */
const PHOTO_MARGIN = 0.25;

/** The photos of an observation on iNaturalist: the bird close first, then in its surroundings when that shows more. */
export const observationPhotos = async (image: Buffer, box: Box, margin = PHOTO_MARGIN) => {
  const wide = await surroundings(image, box, margin);
  return [await cropToBox(image, box, undefined, margin), ...(wide ? [wide] : [])].map(photo => new Uint8Array(photo));
};

/** The photos of an observation from the best frame Frigate has. `null` or its failed response as for `cutBird`. */
export const fetchObservationPhotos = (
  frigateUrl: string,
  detection: { id: string; cameraId: number },
  frame: Frame,
  timeout = 30_000,
) =>
  cutBird(frigateUrl, detection, frame, timeout, (image, source) =>
    observationPhotos(image, frame.box, source === 'unchecked' ? RECORDING_MARGIN : undefined),
  );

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
