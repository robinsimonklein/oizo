import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq, gte } from 'drizzle-orm';
import { consola } from 'consola';
import { z } from 'zod';
import type { BirdPassage, InaturalistSound, SoundClip } from '../../shared/utils/inaturalist';
import { visitSoundTable } from '../database/schema';
import { cacheDir } from './dirs';
import { useDrizzle } from './drizzle';
import { fileExists } from './media-store';
import { HEARD_SCORE } from './sound-analysis';
import { withVisitVideo } from './visit-video';
import { ffmpeg, ffprobe } from './ffmpeg';

// The sound sent with an observation: a passage of the visit's video, which the person can move. It goes by itself only
// where the sound model heard the species: elsewhere it may be another bird, a voice or the wind, and is only sent when a
// person asks for it, once listened to.

const logger = consola.withTag('inaturalist');

/** Sound kept on each side of what the model heard: a song is often cut by a window's edge. */
export const SOUND_MARGIN = 1.5;
/** The longest passage proposed around the best window when the species was heard for longer. */
export const MAX_SONG_SECONDS = 15;
/** The passage proposed when the species was not heard, from the beginning of a longer video. */
export const UNHEARD_SECONDS = 30;

/**
 * The passage to send, from the windows where the species was heard (in seconds of the video, `HEARD_SCORE` or more):
 * the stretch of overlapping windows around the best one, with a margin, at most `MAX_SONG_SECONDS` centered on the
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
  if (end - start > MAX_SONG_SECONDS) {
    const middle = (best.start + best.end) / 2;
    start = Math.max(0, middle - MAX_SONG_SECONDS / 2);
    end = start + MAX_SONG_SECONDS;
  }
  const round = (seconds: number) => Math.round(seconds * 10) / 10;
  return { start: round(start), end: round(end), score: best.score };
};

const heardWindows = (visitId: number, speciesId: number) =>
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
    .all();

/** The passage of a visit where the sound model heard a species, if it did (and listened at all). */
export const inaturalistSoundClip = (visitId: number, speciesId: number) =>
  soundClipOf(heardWindows(visitId, speciesId));

/** Whether the sound model heard a species in this passage: the middle of a window it was heard in is there. */
export const heardWithin = (visitId: number, speciesId: number, { start, end }: BirdPassage) =>
  heardWindows(visitId, speciesId).some(window => {
    const middle = (window.start + window.end) / 2;
    // A passage shorter than a window may be anywhere in it.
    return (middle >= start && middle <= end) || (start >= window.start && end <= window.end);
  });

const loadVisit = (id: number) =>
  useDrizzle().query.visitTable.findFirst({
    where: { id },
    with: { detections: { with: { camera: true } } },
  });

const probeSchema = z.object({
  streams: z.array(z.object({})).default([]),
  format: z.object({ duration: z.coerce.number().positive() }),
});

/**
 * The sound a species of a visit can go with: the length of the video, and the passage proposed. That is where the
 * species was heard, otherwise the whole video, or its first `UNHEARD_SECONDS`: Frigate often
 * sees a bird after it called on its arrival, so when it saw it says little of when to listen. Null without sound.
 */
export const inaturalistSoundOffer = async (visitId: number, speciesId: number): Promise<InaturalistSound | null> => {
  const visit = await loadVisit(visitId);
  if (!visit) return null;
  const found = await withVisitVideo(visit, path =>
    ffprobe(path, 'stream=index:format=duration', probeSchema, 'a:0'),
  ).catch((error: Error) => logger.warn(`Could not read the sound (visit ${visitId}): ${error.message}`));
  if (!found?.streams.length) return null;
  const { duration } = found.format;
  const { start, end } = inaturalistSoundClip(visitId, speciesId) ?? { start: 0, end: UNHEARD_SECONDS };
  // Rounded down: a passage does not go past the video.
  return { duration, passage: { start, end: Math.min(end, Math.floor(duration * 10) / 10) } };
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
  const visit = await loadVisit(visitId);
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
