import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { consola } from 'consola';
import type { BirdPassage } from '../../shared/utils/inaturalist';
import { birdPosition, type Box, videoLength } from '../../shared/utils/visit';
import { sceneFrame } from './crop';
import { cacheDir } from './dirs';
import { useDrizzle } from './drizzle';
import { ffmpeg } from './ffmpeg';
import { presenceEnd } from './grouping';
import { fileExists } from './media-store';
import { probeVideo } from './video-probe';
import { withVisitVideo } from './visit-video';
import { toVisitDetections, visitVideo } from './visit';

// What an observation takes from its visit's video besides the song heard: other photos of its bird.

const logger = consola.withTag('inaturalist');

/** The moments a bird's presence is cut into: all of them are offered on request, one in `FEWER` at first. */
const MOMENTS = 24;
const FEWER = 3;

/** The moments of a passage to take photos at, in milliseconds of the video. */
export const photoTimes = ({ start, end }: BirdPassage, more = false) => [
  ...new Set(
    Array.from({ length: MOMENTS - 1 }, (_, index) => index + 1)
      .filter(step => more || step % FEWER === 0)
      .map(step => Math.round((start + ((end - start) * step) / MOMENTS) * 1000)),
  ),
];

const loadVisit = (id: number) =>
  useDrizzle().query.visitTable.findFirst({
    where: { id },
    with: { detections: { with: { camera: true, species: true } } },
  });
type VideoVisit = NonNullable<Awaited<ReturnType<typeof loadVisit>>>;

/** Where a bird is in its visit's video, in seconds of the file, whose size and length are given. */
const passageIn = async (visit: VideoVisit, detectionId: string, duration: number): Promise<BirdPassage | null> => {
  const row = visit.detections.find(item => item.id === detectionId);
  if (!row) return null;
  const [bird] = toVisitDetections([row], undefined, visit.videoShift);
  const { recordings, preRoll } = await visitVideo(visit);
  const startedAt = visit.clipSavedAt ? (visit.clipStartedAt ?? visit.startedAt) : visit.startedAt;
  const endedAt = (visit.clipSavedAt && visit.clipEndedAt) || visit.endedAt || startedAt;
  const from = startedAt.getTime() - preRoll * 1000;
  // Frigate starts on the key frame before the asked start: the video's extra length is all at its start.
  const lead = Math.max(0, duration - videoLength(recordings, from, endedAt.getTime()));
  const at = (time: Date) =>
    Math.min(Math.max(birdPosition(recordings, from, bird!, time.toISOString()) + lead, 0), duration);
  const start = at(row.startedAt);
  return { start, end: Math.max(at(presenceEnd(row) ?? endedAt), start) };
};

/** Where a bird is in its visit's video, in seconds. Null without a video. */
export const birdPassage = async (visitId: number, detectionId: string) => {
  const visit = await loadVisit(visitId);
  if (!visit) return null;
  const passage = await withVisitVideo(visit, async path =>
    passageIn(visit, detectionId, (await probeVideo(path)).duration),
  );
  return passage ?? null;
};

const photosDir = (visitId: number) => join(cacheDir(), 'inaturalist-photos', String(visitId));
const photoPath = (visitId: number, detectionId: string, at: number) =>
  join(photosDir(visitId), `${detectionId}-${at}.jpg`);

/** Forgets the photos taken from a visit's video, with it. */
export const removeInaturalistPhotos = (visitId: number) =>
  rmSync(photosDir(visitId), { recursive: true, force: true });

/**
 * The photos of a bird taken from its visit's video at these moments (or at those of its passage: `more` of them, or a
 * few), framed as its scene: never the whole image, which may show the house. Kept in the cache for the window to show
 * them and the sending to use the same files. Those that cannot be taken (no video, nothing at that moment) are missing.
 */
export const videoPhotos = async (
  visitId: number,
  bird: { id: string; box: Box | null },
  wanted: number[] | { more: boolean },
): Promise<{ at: number; path: string }[]> => {
  const kept = (times: number[]) =>
    times.map(at => ({ at, path: photoPath(visitId, bird.id, at) })).filter(({ path }) => fileExists(path));
  if (Array.isArray(wanted) && kept(wanted).length === wanted.length) return kept(wanted);

  const visit = bird.box && (await loadVisit(visitId));
  if (!visit) return [];
  try {
    const photos = await withVisitVideo(visit, async video => {
      const { width, height, duration } = await probeVideo(video);
      const passage = Array.isArray(wanted) ? null : await passageIn(visit, bird.id, duration);
      const times = Array.isArray(wanted) ? wanted : passage ? photoTimes(passage, wanted.more) : [];
      const frame = sceneFrame(bird.box!, width, height);
      mkdirSync(photosDir(visitId), { recursive: true });
      for (const at of times) {
        const path = photoPath(visitId, bird.id, at);
        if (fileExists(path)) continue;
        const partial = `${path}.part`;
        await ffmpeg(
          [
            '-y',
            ...['-ss', (at / 1000).toFixed(3), '-i', video, '-frames:v', '1'],
            ...['-vf', `crop=${frame.width}:${frame.height}:${frame.left}:${frame.top}`],
            ...['-q:v', '2', '-c:v', 'mjpeg', '-f', 'image2', '-update', '1', partial],
          ],
          { timeout: 30_000 },
        ).catch((error: Error) => logger.debug(`No photo at ${at} ms (visit ${visitId}): ${error.message}`));
        // Past the video's end, there is nothing to write.
        if (existsSync(partial)) renameSync(partial, path);
      }
      return kept(times);
    });
    return photos ?? [];
  } catch (error) {
    logger.warn(`Could not take photos from the video (visit ${visitId}): ${(error as Error).message ?? error}`);
    return [];
  }
};
