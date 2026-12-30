import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { cameraTable, siteTable, speciesTable, visitSoundTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import {
  birdSoundClip,
  cutInaturalistSound,
  inaturalistSoundClip,
  MAX_SOUND_SECONDS,
  SOUND_MARGIN,
  soundClipOf,
} from '../../server/utils/inaturalist-sound';
import { clipPath } from '../../server/utils/media-store';
import { HEARD_SCORE } from '../../server/utils/sound-analysis';
import { seedSpecies } from '../../server/utils/species';
import { emptyDatabase } from '../helpers';

const db = () => useDrizzle();
const speciesId = (englishName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('passage sent with an observation', () => {
  it('takes the heard windows around the best one, with a margin', () => {
    expect(
      soundClipOf([
        { start: 3, end: 6, score: 0.4 },
        { start: 4.5, end: 7.5, score: 0.8 },
        { start: 6, end: 9, score: 0.3 },
        // Apart: another moment.
        { start: 20, end: 23, score: 0.5 },
      ]),
    ).toEqual({ start: 3 - SOUND_MARGIN, end: 9 + SOUND_MARGIN, score: 0.8 });
  });

  it('starts no earlier than the video, and keeps a long song to its best part', () => {
    expect(soundClipOf([{ start: 0, end: 3, score: 0.5 }])).toEqual({ start: 0, end: 3 + SOUND_MARGIN, score: 0.5 });

    const song = Array.from({ length: 30 }, (_, index) => ({
      start: index * 1.5,
      end: index * 1.5 + 3,
      score: index === 20 ? 0.9 : 0.3,
    }));
    const clip = soundClipOf(song)!;
    expect(clip.end - clip.start).toBe(MAX_SOUND_SECONDS);
    // Centered on the best window (30 to 33 s).
    expect((clip.start + clip.end) / 2).toBe(31.5);
  });

  it('starts with the arrival of a bird nobody heard, for as long as it stayed', () => {
    expect(birdSoundClip({ start: 5, end: 9 })).toEqual({ start: 5 - SOUND_MARGIN, end: 9 + SOUND_MARGIN });
    expect(birdSoundClip({ start: 0.5, end: 90 })).toEqual({ start: 0, end: MAX_SOUND_SECONDS });
  });

  it('offers nothing when the species was not heard', () => {
    expect(soundClipOf([])).toBeNull();
  });
});

describe('sound of a visit', () => {
  let visitId: number;

  beforeEach(() => {
    emptyDatabase();
    seedSpecies();
    const siteId = db()
      .insert(siteTable)
      .values({ name: 'Mangeoire', type: 'feeder', createdAt: new Date() })
      .returning()
      .get().id;
    db()
      .insert(cameraTable)
      .values({ siteId, frigateName: 'jardin', createdAt: new Date(0) })
      .run();
    visitId = db()
      .insert(visitTable)
      .values({ siteId, startedAt: new Date(0), endedAt: new Date(20_000) })
      .returning()
      .get().id;
  });

  const heard = (species: string, start: number, score: number) =>
    db()
      .insert(visitSoundTable)
      .values({ visitId, speciesId: speciesId(species), start, end: start + 3, score })
      .run();

  it('is offered only for the species confirmed, and only once heard', () => {
    heard('Great tit', 6, 0.7);
    heard('European robin', 1.5, 0.9);
    // Kept for the identification, but not heard.
    heard('Common chaffinch', 6, HEARD_SCORE - 0.05);

    expect(inaturalistSoundClip(visitId, speciesId('Great tit'))).toEqual({
      start: 6 - SOUND_MARGIN,
      end: 9 + SOUND_MARGIN,
      score: expect.closeTo(0.7, 5),
    });
    expect(inaturalistSoundClip(visitId, speciesId('Common chaffinch'))).toBeNull();
  });

  it.skipIf(!hasFfmpeg)('cuts the passage from the video, its sound copied as M4A', async () => {
    const video = clipPath(visitId);
    mkdirSync(dirname(video), { recursive: true });
    execFileSync('ffmpeg', [
      ...['-hide_banner', '-loglevel', 'error', '-y'],
      ...['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=10:duration=12'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=4000:sample_rate=24000:duration=12'],
      ...['-c:v', 'libx264', '-c:a', 'aac', '-shortest', video],
    ]);

    const path = (await cutInaturalistSound(visitId, { start: 4.5, end: 10.5, score: 0.7 }))!;
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], {
        encoding: 'utf8',
      }),
    ) as { streams: { codec_type: string; codec_name: string }[]; format: { duration: string } };
    expect(probe.streams.map(stream => `${stream.codec_type}/${stream.codec_name}`)).toEqual(['audio/aac']);
    expect(Number(probe.format.duration)).toBeCloseTo(6, 0);
  });

  it('has nothing to cut once the video is gone', async () => {
    expect(await cutInaturalistSound(visitId, { start: 0, end: 3, score: 0.7 })).toBeNull();
  });
});
