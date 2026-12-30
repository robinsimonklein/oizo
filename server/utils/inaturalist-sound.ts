import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq, gte } from 'drizzle-orm';
import { consola } from 'consola';
import type { BirdPassage, SoundClip } from '../../shared/utils/inaturalist';
import { visitSoundTable } from '../database/schema';
import { cacheDir } from './dirs';
import { useDrizzle } from './drizzle';
import { fileExists } from './media-store';
import { HEARD_SCORE } from './sound-analysis';
import { birdPassage } from './inaturalist-video';
import { withVisitVideo } from './visit-video';
import { ffmpeg } from './ffmpeg';

// The sound sent with an observation: a short passage of the visit's video, where the sound model heard the species,
// otherwise while the bird was there. It goes by itself only in the first case: the other may be another bird, a voice or
// the wind, and is only sent when a person asks for it, once listened to.

const logger = consola.withTag('inaturalist');

/** Sound kept on each side of what the model heard: a song is often cut by a window's edge. */
export const SOUND_MARGIN = 1.5;
/** The longest passage sent: around the best window when the species was heard for longer. */
export const MAX_SOUND_SECONDS = 15;

/**
 * The passage to send, from the windows where the species was heard (in seconds of the video, `HEARD_SCORE` or more):
 * the stretch of overlapping windows around the best one, with a margin, at most `MAX_SOUND_SECONDS` centered on the
 * best window. Null when nothing was heard.
 */
export const soundClipOf = (windows: { start: number; end: number; score: number }[]): SoundClip | null => {
  if (!windows.length) return null;
  const sorted = [...windows].sort((a, b) => a.start - b.start);
  const best = sorted.reduce((top, window) => (window.score > top.score ? window : top));

  // Overlapping windows around the best one, on both sides.
  let start = best.start;
  let end = best.end;
  for (let grown = true; grown;) {
    grown = false;
    for (const window of sorted) {
      if (window.start <= end && window.end >= start && (window.start < start || window.end > end)) {
        start = Math.min(start, window.start);
        end = Math.max(end, window.end);
        grown = true;
      }
    }
  }
  start = Math.max(0, start - SOUND_MARGIN);
  end += SOUND_MARGIN;
  if (end - start > MAX_SOUND_SECONDS) {
    const middle = (best.start + best.end) / 2;
    start = Math.max(0, middle - MAX_SOUND_SECONDS / 2);
    end = start + MAX_SOUND_SECONDS;
  }
  const round = (seconds: number) => Math.round(seconds * 10) / 10;
  return { start: round(start), end: round(end), score: best.score };
};

/** The passage of a visit where the sound model heard a species, if it did (and listened at all). */
export const inaturalistSoundClip = (visitId: number, speciesId: number) =>
  soundClipOf(
    useDrizzle()
      .select({ start: visitSoundTable.start, end: visitSoundTable.end, score: visitSoundTable.score })
      .from(visitSoundTable)
      .where(
        and(
          eq(visitSoundTable.visitId, visitId),
          eq(visitSoundTable.speciesId, speciesId),
          gte(visitSoundTable.score, HEARD_SCORE),
        ),
      )
      .all(),
  );

/** The passage of a bird nobody heard: from its arrival, as long as it stayed, with the margin of a song. */
export const birdSoundClip = ({ start, end }: BirdPassage): BirdPassage => {
  const round = (seconds: number) => Math.round(seconds * 10) / 10;
  const from = Math.max(0, start - SOUND_MARGIN);
  return { start: round(from), end: round(Math.min(end + SOUND_MARGIN, from + MAX_SOUND_SECONDS)) };
};

/** The sound to send with a species of a visit, cut from its video (see `cutInaturalistSound`). */
export const inaturalistSound = async (visitId: number, speciesId: number, detectionId: string | null) => {
  const heard = inaturalistSoundClip(visitId, speciesId);
  if (heard) return cutInaturalistSound(visitId, heard);
  const passage = detectionId ? await birdPassage(visitId, detectionId).catch(() => null) : null;
  return passage && cutInaturalistSound(visitId, birdSoundClip(passage));
};

const soundsDir = (visitId: number) => join(cacheDir(), 'inaturalist-sounds', String(visitId));

/** Forgets the passages cut from a visit's video, with it. */
export const removeInaturalistSounds = (visitId: number) =>
  rmSync(soundsDir(visitId), { recursive: true, force: true });

/**
 * The passage cut from the visit's video, as M4A (AAC, as recorded: copied, not encoded again), kept in the cache for
 * the window to play it and the sending to use the same file. Null when the video or its sound is no longer there, or
 * ffmpeg is missing.
 */
export const cutInaturalistSound = async (visitId: number, clip: BirdPassage) => {
  const path = join(soundsDir(visitId), `${clip.start}-${clip.end}.m4a`);
  if (fileExists(path)) return path;
  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: visitId },
    with: { detections: { with: { camera: true } } },
  });
  if (!visit) return null;
  try {
    mkdirSync(soundsDir(visitId), { recursive: true });
    const partial = `${path}.part`;
    const cut = await withVisitVideo(visit, async video => {
      await ffmpeg(
        [
          '-y',
          ...['-ss', String(clip.start), '-i', video, '-t', String(clip.end - clip.start)],
          ...['-map', '0:a:0', '-vn', '-c:a', 'copy', '-movflags', '+faststart', '-f', 'ipod', partial],
        ],
        { timeout: 60_000 },
      );
      return true;
    });
    if (!cut) return null;
    renameSync(partial, path);
    return path;
  } catch (error) {
    logger.warn(`Could not cut the sound (visit ${visit.id}): ${(error as Error).message ?? error}`);
    return null;
  }
};
