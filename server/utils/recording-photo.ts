import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { and, asc, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import sharp from 'sharp';
import type { Box } from '../../shared/utils/visit';
import { cameraTable, detectionTable } from '../database/schema';
import { cropToBox, validBox } from './crop';
import { RECORDING_MARGIN, recordingPath, SAME_BIRD } from './bird-image';
import { colorLikeness } from './image-likeness';
import { useDrizzle } from './drizzle';
import { detectionChanged } from './events';
import { fetchDetectSize, frigateEndpoint } from './frigate';
import { IDENTIFY_DELAY_MS } from './identify-soon';
import { reportFailure } from './jobs';
import { detectionImagePath } from './media-store';
import { cropScore } from './photo-score';
import { isDue, retryAt } from './retries';

const BATCH = 5;
/** Frames looked at around the time the bird was last seen, in milliseconds: see `video-shift.ts` for how far. */
const SHIFTS = [-1000, -750, -500, -250, 0, 250, 500];
/** Where the scene without the bird is: well after Frigate let it go, otherwise well before it saw it. */
const EMPTY_AFTER = 1000;
const EMPTY_BEFORE = -5000;
/** Width of the small image, like Frigate's own. */
const THUMBNAIL = 320;

/** The box Frigate gives in pixels (left, top, right, bottom), relative to the image (x, y, width, height). */
export const relativeBox = (
  [left, top, right, bottom]: [number, number, number, number],
  { width, height }: { width: number; height: number },
): Box | null => {
  const share = (value: number, size: number) => Math.min(Math.max(value / size, 0), 1);
  const [x, y] = [share(left, width), share(top, height)];
  const box: Box = [x, y, share(right, width) - x, share(bottom, height) - y];
  return validBox(box) ? box : null;
};

/**
 * The frame that shows the bird in its box: the one whose colors there are the furthest from the scene without it.
 * `null` when none is far enough: the bird was already gone, or is in the reference too.
 */
export const frameWithBird = async (frames: Buffer[], empty: Buffer, box: Box) => {
  let best: { image: Buffer; likeness: number } | null = null;
  for (const image of frames) {
    const likeness = await colorLikeness(empty, image, box);
    if (likeness < SAME_BIRD && (!best || likeness < best.likeness)) best = { image, likeness };
  }
  return best?.image ?? null;
};

/**
 * Takes the photo of the birds Frigate kept no image of from its recording. Frigate only keeps a snapshot of a bird it
 * saw move: one it confirms as it flies off has none, though the camera filmed it. Its last message says where the bird
 * was. The bird then goes on like any other: identified, shown, offered to review.
 */
export const takeMissingPhotos = async (frigateUrl: string, now = Date.now()) => {
  const db = useDrizzle();
  const pending = db
    .select({ detection: detectionTable, camera: cameraTable.frigateName })
    .from(detectionTable)
    .innerJoin(cameraTable, eq(cameraTable.id, detectionTable.cameraId))
    .where(
      and(
        eq(detectionTable.hasSnapshot, false),
        isNotNull(detectionTable.lastBox),
        isNull(detectionTable.dismissedAt),
        // Frigate needs a moment to write the recording.
        lt(detectionTable.endedAt, new Date(now - IDENTIFY_DELAY_MS)),
        isDue(detectionTable.mediaAttempts, detectionTable.mediaRetryAt, now),
      ),
    )
    .orderBy(asc(detectionTable.startedAt))
    .limit(BATCH)
    .all();

  let done = 0;
  for (const { detection, camera } of pending) {
    const { id, startedAt, endedAt, lastSeenAt, lastBox } = detection;
    const seenAt = lastSeenAt ?? startedAt;
    const frameAt = async (time: number) => {
      const response = await fetch(frigateEndpoint(frigateUrl, recordingPath(camera, time)), {
        signal: AbortSignal.timeout(15_000),
      });
      return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
    };

    try {
      const size = await fetchDetectSize(frigateUrl, camera);
      const box = size && relativeBox(lastBox!, size);
      const empty =
        box &&
        ((await frameAt(endedAt!.getTime() + EMPTY_AFTER)) ?? (await frameAt(startedAt.getTime() + EMPTY_BEFORE)));
      const frames: Buffer[] = [];
      if (empty)
        for (const shift of SHIFTS) {
          const frame = await frameAt(seenAt.getTime() + shift);
          if (frame) frames.push(frame);
        }
      const photo = box && empty && (await frameWithBird(frames, empty, box));
      if (photo) {
        const crop = await cropToBox(photo, box, undefined, RECORDING_MARGIN);
        const thumbnail = await sharp(crop).resize({ width: THUMBNAIL, withoutEnlargement: true }).webp().toBuffer();
        const images = { 'snapshot.jpg': photo, 'crop.jpg': crop, 'thumbnail.webp': thumbnail } as const;
        for (const [name, data] of Object.entries(images)) {
          const path = detectionImagePath(id, name as keyof typeof images)!;
          mkdirSync(dirname(path), { recursive: true });
          await writeFile(path, data);
        }
        db.update(detectionTable)
          .set({
            hasSnapshot: true,
            box,
            snapshotAt: seenAt,
            mediaSavedAt: new Date(now),
            mediaRetryAt: null,
            photoScore: await cropScore(id),
          })
          .where(eq(detectionTable.id, id))
          .run();
        detectionChanged(id);
        done++;
        continue;
      }
    } catch (error) {
      reportFailure(error);
    }
    // The recording may not be written yet; without the bird in it, the visit stays without an image.
    const attempts = detection.mediaAttempts + 1;
    db.update(detectionTable)
      .set({ mediaAttempts: attempts, mediaRetryAt: retryAt(attempts, now) })
      .where(eq(detectionTable.id, id))
      .run();
  }
  return done;
};
