import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { consola } from 'consola';
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import {
  type Box,
  LEGACY_PRE_ROLL,
  type Recording,
  videoInstant,
  videoLength,
  videoPosition,
} from '../../shared/utils/visit';
import { detectionTable, visitTable } from '../database/schema';
import { greyPatch, PATCH, patchLikeness, patchOf, squareAround } from './crop';
import { useDrizzle } from './drizzle';
import { detectionChanged } from './events';
import { clipPath, detectionImagePath, fileExists } from './media-store';
import { MAX_TRIES } from './retries';
import { probeVideo } from './video-probe';

const logger = consola.withTag('video-shift');
const run = promisify(execFile);

/**
 * Where the snapshot's frame is looked for in the video, around its own time, in seconds. Frigate dates each recording
 * to the second, so the video is up to a second away from the detections, differently from one recording to the next.
 */
const BEFORE = 1.5;
const AFTER = 0.75;
/** Frames compared per second of video. */
const RATE = 10;
/** Likeness above which a frame of the video is the snapshot's. */
const SAME_FRAME = 0.95;
/** Frames this close to the best one could be the snapshot's just as well. */
const AS_GOOD = 0.01;
/** Beyond this spread of them, in milliseconds, the bird stood still: they say nothing of when the snapshot was taken. */
const STILL = 300;
/** Visits measured per run of the media task. */
const BATCH = 10;

/**
 * When the snapshot was taken by the video's clock, against its own time, from how alike each frame is to it. `null`
 * when no frame is the snapshot's, or when too many are.
 */
export const shiftFrom = (frames: { shift: number; likeness: number }[]) => {
  const best = Math.max(...frames.map(frame => frame.likeness), 0);
  if (best < SAME_FRAME) return null;
  const alike = frames.filter(frame => frame.likeness >= best - AS_GOOD).map(frame => frame.shift);
  const [first, last] = [Math.min(...alike), Math.max(...alike)];
  // The best match on the edge of what was looked at: the frame itself may be beyond.
  const shifts = frames.map(frame => frame.shift);
  if (first === Math.min(...shifts) || last === Math.max(...shifts)) return null;
  return last - first > STILL ? null : Math.round((first + last) / 2);
};

/** The likeness of the frames of a video around a time to a snapshot, around the bird's box. */
const compareFrames = async (
  path: string,
  size: { width: number; height: number },
  at: number,
  patch: number[],
  box: Box,
) => {
  const start = Math.max(0, at - BEFORE);
  const { left, top, width, height } = squareAround(box, size.width, size.height);
  const { stdout } = await run(
    'ffmpeg',
    [
      ...['-hide_banner', '-loglevel', 'error', '-ss', start.toFixed(3), '-t', String(at + AFTER - start), '-i', path],
      ...[
        '-an',
        '-vf',
        `fps=${RATE},crop=${width}:${height}:${left}:${top},scale=${PATCH}:${PATCH}:flags=area,format=gray`,
      ],
      ...['-f', 'rawvideo', '-'],
    ],
    { timeout: 60_000, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 },
  );
  const frames: { at: number; likeness: number }[] = [];
  for (let index = 0; (index + 1) * PATCH ** 2 <= stdout.length; index++) {
    const pixels = stdout.subarray(index * PATCH ** 2, (index + 1) * PATCH ** 2);
    frames.push({ at: start + index / RATE, likeness: patchLikeness(patch, greyPatch(pixels)) });
  }
  return frames;
};

type ClipVisit = { id: number; startedAt: Date; endedAt: Date; preRoll: number; recordings: Recording[] };
type Bird = { id: string; box: Box; snapshotAt: Date };

/** How far a visit's video is from the times of its birds, in milliseconds, for those it can be told. */
export const measureShifts = async (visit: ClipVisit, birds: Bird[]) => {
  const path = clipPath(visit.id);
  const size = await probeVideo(path);
  const from = visit.startedAt.getTime() - visit.preRoll * 1000;
  const lead = Math.max(0, size.duration - videoLength(visit.recordings, from, visit.endedAt.getTime()));

  const shifts = new Map<string, number>();
  for (const { id, box, snapshotAt } of birds) {
    const snapshot = detectionImagePath(id, 'snapshot.jpg');
    if (!fileExists(snapshot)) continue;
    const patch = await patchOf(await readFile(snapshot!), box);
    const at = videoPosition(visit.recordings, from, snapshotAt.getTime()) + lead;
    const frames = await compareFrames(path, size, at, patch, box);
    const shift = shiftFrom(
      frames.map(frame => ({
        shift: videoInstant(visit.recordings, from, frame.at - lead) - snapshotAt.getTime(),
        likeness: frame.likeness,
      })),
    );
    if (shift !== null) shifts.set(id, shift);
  }
  return shifts;
};

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Shifts of the camera's latest birds that stand in for a visit where none can be measured. */
const RECENT = 20;
const cameraShift = (cameraId: number) =>
  median(
    useDrizzle()
      .select({ shift: detectionTable.videoShift })
      .from(detectionTable)
      .where(and(eq(detectionTable.cameraId, cameraId), isNotNull(detectionTable.videoShift)))
      .orderBy(desc(detectionTable.startedAt))
      .limit(RECENT)
      .all()
      .map(({ shift }) => shift!),
  );

/**
 * Measures how far copied videos are from the times of their birds, by finding each bird's snapshot in the video: the
 * marks are then where the bird is seen. A bird that cannot be measured (it stood still) takes the median of its
 * visit's, or of the camera's latest. The latest visits first, those copied before it existed included.
 */
export const measureVideoShifts = async () => {
  const db = useDrizzle();
  const pending = db
    .select()
    .from(visitTable)
    .where(and(isNotNull(visitTable.clipSavedAt), isNotNull(visitTable.clipRecordings), isNull(visitTable.videoShift)))
    .orderBy(desc(visitTable.startedAt))
    .limit(BATCH)
    .all();

  let done = 0;
  for (const visit of pending) {
    const detections = db.select().from(detectionTable).where(eq(detectionTable.visitId, visit.id)).all();
    // Images still to copy: measured with them, at the next run.
    if (detections.some(item => item.hasSnapshot && !item.mediaSavedAt && item.mediaAttempts < MAX_TRIES)) continue;

    let shifts = new Map<string, number>();
    try {
      shifts = await measureShifts(
        {
          id: visit.id,
          startedAt: visit.clipStartedAt ?? visit.startedAt,
          endedAt: visit.clipEndedAt ?? visit.endedAt ?? visit.startedAt,
          preRoll: visit.clipPreRoll ?? LEGACY_PRE_ROLL,
          recordings: visit.clipRecordings!,
        },
        detections.flatMap(({ id, box, snapshotAt }) => (box && snapshotAt ? [{ id, box, snapshotAt }] : [])),
      );
    } catch (error) {
      // Without ffmpeg, nothing can be measured, now or for the next visits.
      if ((error as { code?: string }).code === 'ENOENT') return done;
      logger.warn(`Not measured (visit ${visit.id}): ${error instanceof Error ? error.message : error}`);
    }
    db.transaction(tx => {
      for (const { id } of detections)
        tx.update(detectionTable)
          .set({ videoShift: shifts.get(id) ?? null })
          .where(eq(detectionTable.id, id))
          .run();
    });
    const [first] = detections;
    const videoShift = median([...shifts.values()]) ?? (first && cameraShift(first.cameraId)) ?? 0;
    db.update(visitTable).set({ videoShift }).where(eq(visitTable.id, visit.id)).run();
    if (first) detectionChanged(first.id);
    done++;
  }
  return done;
};
