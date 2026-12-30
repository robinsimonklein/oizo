import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { cameraTable, siteTable, speciesTable, visitSoundTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import {
  cutInaturalistSound,
  heardWithin,
  inaturalistSoundClip,
  inaturalistSoundOffer,
  MAX_SONG_SECONDS,
  SOUND_MARGIN,
  soundClipOf,
} from '../../server/utils/inaturalist-sound';
import { clipPath } from '../../server/utils/media-store';
import { HEARD_SCORE } from '../../server/utils/sound-analysis';
import { seedSpecies } from '../../server/utils/species';
import { MAX_SOUND_SECONDS } from '../../shared/utils/inaturalist';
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
    expect(clip.end - clip.start).toBe(MAX_SONG_SECONDS);
    // Centered on the best window (30 to 33 s).
    expect((clip.start + clip.end) / 2).toBe(31.5);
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

  it('is said to hold the species only where it was heard', () => {
    heard('Great tit', 6, 0.7);
    const tit = speciesId('Great tit');
    expect(heardWithin(visitId, tit, { start: 4, end: 10 })).toBe(true);
    expect(heardWithin(visitId, tit, { start: 8, end: 9 })).toBe(true);
    expect(heardWithin(visitId, tit, { start: 0, end: 6.5 })).toBe(false);
    expect(heardWithin(visitId, speciesId('European robin'), { start: 4, end: 10 })).toBe(false);
  });

  const record = (seconds: number, sound = true) => {
    const video = clipPath(visitId);
    mkdirSync(dirname(video), { recursive: true });
    execFileSync('ffmpeg', [
      ...['-hide_banner', '-loglevel', 'error', '-y'],
      ...['-f', 'lavfi', '-i', `testsrc=size=64x48:rate=10:duration=${seconds}`],
      ...(sound ? ['-f', 'lavfi', '-i', `sine=frequency=4000:sample_rate=24000:duration=${seconds}`] : []),
      ...['-c:v', 'libx264', ...(sound ? ['-c:a', 'aac'] : []), '-shortest', video],
    ]);
  };

  it.skipIf(!hasFfmpeg)('is proposed where the species was heard, otherwise from the beginning', async () => {
    const tit = speciesId('Great tit');
    record(12);
    expect(await inaturalistSoundOffer(visitId, tit)).toEqual({
      duration: expect.closeTo(12, 0),
      passage: { start: 0, end: expect.closeTo(12, 0) },
    });
    heard('Great tit', 9, 0.7);
    const offer = (await inaturalistSoundOffer(visitId, tit))!;
    expect(offer.passage.start).toBe(9 - SOUND_MARGIN);
    expect(offer.passage.end).toBeLessThanOrEqual(offer.duration);

    record(40);
    expect((await inaturalistSoundOffer(visitId, speciesId('European robin')))!.passage).toEqual({
      start: 0,
      end: MAX_SOUND_SECONDS,
    });
    record(2, false);
    expect(await inaturalistSoundOffer(visitId, tit)).toBeNull();
  });

  it.skipIf(!hasFfmpeg)('cuts the passage from the video, its sound copied as M4A', async () => {
    record(12);

    const path = (await cutInaturalistSound(visitId, { start: 4.5, end: 10.5 }))!;
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], {
        encoding: 'utf8',
      }),
    ) as { streams: { codec_type: string; codec_name: string }[]; format: { duration: string } };
    expect(probe.streams.map(stream => `${stream.codec_type}/${stream.codec_name}`)).toEqual(['audio/aac']);
    expect(Number(probe.format.duration)).toBeCloseTo(6, 0);
  });

  it('has nothing to cut once the video is gone', async () => {
    expect(await cutInaturalistSound(visitId, { start: 0, end: 3 })).toBeNull();
  });
});
