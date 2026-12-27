import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import classes from '../../server/database/classes/sound.json';
import {
  cameraTable,
  detectionTable,
  siteTable,
  speciesTable,
  visitSoundTable,
  visitSpeciesTable,
  visitTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { recordsSound } from '../../server/utils/frigate';
import { getSettings, saveSettings } from '../../server/utils/settings';
import {
  analyzeVisitSound,
  HEARD_SCORE,
  heardSpecies,
  heardWindows,
  keptWindows,
  KEPT_SCORE,
  LISTENED_WITH,
  windowStarts,
} from '../../server/utils/sound-analysis';
import { soundModelPath, soundModelState, startSoundModelDownload } from '../../server/utils/sound-model';
import { soundTrial } from '../../server/utils/sound-trial';
import { seedSpecies } from '../../server/utils/species';
import { emptyDatabase } from '../helpers';

const db = () => useDrizzle();
const speciesId = (englishName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;
// The model's output of a species of the reference.
const outputOf = (englishName: string) =>
  Number(Object.entries(classes.species).find(([, name]) => name === englishName)![0]);

describe('windows of the sound', () => {
  it('cuts 3 seconds every 1.5, the last one completed with silence', () => {
    // At 10 samples a second: windows of 30, every 15.
    expect(windowStarts(70, 10)).toEqual([0, 15, 30, 45]);
    expect(windowStarts(30, 10)).toEqual([0]);
    expect(windowStarts(20, 10)).toEqual([0]);
    expect(windowStarts(0, 10)).toEqual([]);
  });

  it('keeps the species of the reference scoring enough, at the time of the video', () => {
    const count = classes.classes;
    const scores = new Float32Array(2 * count).fill(0.02);
    scores[count + outputOf('Great tit')] = 0.8;
    scores[outputOf('European robin')] = KEPT_SCORE - 0.01;
    const heard = heardWindows(scores, [0, 15], { rate: 10, classes: count, offset: 0.5 });
    expect(heard).toEqual([{ species: 'Great tit', start: 2, end: 5, score: expect.closeTo(0.8, 5) }]);
  });

  it('keeps the image candidates whatever their score, and only their best window when they stay faint', () => {
    const count = classes.classes;
    const scores = new Float32Array(3 * count).fill(0.001);
    scores[outputOf('Marsh tit')] = 0.02;
    scores[count + outputOf('Marsh tit')] = 0.034;
    scores[2 * count + outputOf('Great tit')] = 0.5;
    const windows = heardWindows(scores, [0, 15, 30], { rate: 10, classes: count, offset: 0 }, new Set(['Marsh tit']));
    expect(windows.filter(window => window.species === 'Marsh tit')).toHaveLength(3);
    expect(keptWindows(windows)).toEqual([
      { species: 'Marsh tit', start: 1.5, end: 4.5, score: expect.closeTo(0.034, 5) },
      { species: 'Great tit', start: 3, end: 6, score: expect.closeTo(0.5, 5) },
    ]);
  });

  it('matches the model with most species of the reference', () => {
    expect(classes.classes).toBe(11_725);
    expect(new Set(Object.values(classes.species)).size).toBeGreaterThan(1_700);
    expect(Object.values(classes.species)).toContain('Eurasian wren');
  });
});

describe('cameras whose sound is recorded', () => {
  it('reads it from the arguments of the recordings', () => {
    expect(recordsSound('preset-record-generic-audio-copy')).toBe(true);
    expect(recordsSound('preset-record-generic-audio-aac')).toBe(true);
    expect(recordsSound('preset-record-generic')).toBe(false);
    expect(recordsSound(['-f', 'segment', '-c:v', 'copy', '-c:a', 'aac'])).toBe(true);
    expect(recordsSound('-f segment -c copy -an')).toBe(false);
    expect(recordsSound(undefined)).toBe(false);
  });
});

describe('birds heard during a visit', () => {
  let visitId: number;
  let siteId: number;

  beforeEach(() => {
    emptyDatabase();
    seedSpecies();
    siteId = db()
      .insert(siteTable)
      .values({ name: 'Mangeoire', type: 'feeder', createdAt: new Date() })
      .returning()
      .get().id;
    visitId = db()
      .insert(visitTable)
      .values({ siteId, startedAt: new Date(0), endedAt: new Date(60_000) })
      .returning()
      .get().id;
  });

  const heard = (species: string, start: number, score: number) =>
    db()
      .insert(visitSoundTable)
      .values({ visitId, speciesId: speciesId(species), start, end: start + 3, score })
      .run();

  it('lists the species heard, best first, their windows merged', () => {
    heard('Great tit', 1.5, 0.6);
    heard('Great tit', 3, 0.9);
    heard('Great tit', 12, 0.4);
    heard('European robin', 20, 0.5);
    // Kept for later, but not heard yet.
    heard('Common chaffinch', 6, HEARD_SCORE - 0.05);

    expect(heardSpecies({ id: visitId, siteId }, 'fr')).toEqual([
      {
        speciesId: speciesId('Great tit'),
        name: 'Mésange charbonnière',
        scientificName: 'Parus major',
        seen: false,
        score: expect.closeTo(0.9, 5),
        moments: [
          { start: 1.5, end: 6 },
          { start: 12, end: 15 },
        ],
      },
      expect.objectContaining({ name: 'Rougegorge familier', moments: [{ start: 20, end: 23 }] }),
    ]);
  });

  it('says which species heard are also seen on the video', () => {
    heard('Great tit', 3, 0.9);
    heard('European robin', 20, 0.5);
    db()
      .insert(visitSpeciesTable)
      .values({ visitId, speciesId: speciesId('Great tit'), birds: 1, detections: 1, reviewed: false })
      .run();

    expect(heardSpecies({ id: visitId, siteId }, 'en').map(({ name, seen }) => ({ name, seen }))).toEqual([
      { name: 'Great tit', seen: true },
      { name: 'European robin', seen: false },
    ]);
  });

  it('says, on trial, what the sound would change to a hesitant bird, without changing it', () => {
    const cameraId = db()
      .insert(cameraTable)
      .values({ siteId, frigateName: 'jardin', createdAt: new Date(0) })
      .returning()
      .get().id;
    const [willow, marsh] = [speciesId('Willow tit'), speciesId('Marsh tit')];
    db()
      .insert(detectionTable)
      .values({
        id: 'tit',
        cameraId,
        visitId,
        startedAt: new Date(0),
        speciesId: willow,
        speciesScore: 0.5,
        alternatives: [
          { speciesId: willow, score: 0.5 },
          { speciesId: marsh, score: 0.4 },
        ],
        hasSnapshot: true,
        hasClip: true,
      })
      .run();
    const listened = { id: visitId, siteId, soundModel: LISTENED_WITH };
    expect(soundTrial({ ...listened, soundModel: null }, 'en')).toBeNull();
    // Nothing heard of either: the suggestion stays.
    expect(soundTrial(listened, 'en')).toMatchObject({ hesitant: 1, changes: [], heard: 0, weight: 0.5 });

    heard('Marsh tit', 4.5, 0.6);
    expect(soundTrial(listened, 'en')!.changes).toEqual([
      { from: { speciesId: willow, name: 'Willow tit' }, to: { speciesId: marsh, name: 'Marsh tit' }, birds: 1 },
    ]);
    expect(db().select().from(detectionTable).get()!.speciesId).toBe(willow);
  });

  describe('listening', () => {
    const previousUrl = getSettings().frigateUrl;
    afterEach(() => {
      vi.unstubAllGlobals();
      saveSettings({ frigateUrl: previousUrl });
    });

    it('counts a visit whose video Frigate no longer has as listened to, with nothing heard', async () => {
      saveSettings({ frigateUrl: 'http://frigate.test:5000' });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Not Found', { status: 404 })),
      );
      heard('Great tit', 0, 0.9);
      const visit = db().select().from(visitTable).where(eq(visitTable.id, visitId)).get()!;

      const done = await analyzeVisitSound({
        ...visit,
        detections: [{ camera: { frigateName: 'jardin' } }],
        candidates: new Set<string>(),
      });

      expect(done).toBe(true);
      expect(db().select().from(visitSoundTable).all()).toEqual([]);
      expect(db().select().from(visitTable).where(eq(visitTable.id, visitId)).get()).toMatchObject({
        soundStartedAt: visit.startedAt,
        soundEndedAt: visit.endedAt,
        soundModel: LISTENED_WITH,
      });
    });

    it('waits for the next run when Frigate cannot be reached', async () => {
      saveSettings({ frigateUrl: 'http://frigate.test:5000' });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Bad Gateway', { status: 502 })),
      );
      const visit = db().select().from(visitTable).where(eq(visitTable.id, visitId)).get()!;

      expect(
        await analyzeVisitSound({
          ...visit,
          detections: [{ camera: { frigateName: 'jardin' } }],
          candidates: new Set<string>(),
        }),
      ).toBe(false);
      expect(db().select().from(visitTable).where(eq(visitTable.id, visitId)).get()!.soundModel).toBeNull();
    });
  });
});

describe('sound model download', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refuses a file whose checksum does not match, leaving nothing behind', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );
    startSoundModelDownload();
    await vi.waitFor(async () => expect((await soundModelState()).download.status).toBe('failed'));

    const state = await soundModelState();
    expect(state).toMatchObject({ installed: null, upToDate: false, download: { status: 'failed' } });
    expect(existsSync(soundModelPath())).toBe(false);
    expect(existsSync(`${soundModelPath()}.download`)).toBe(false);
  });

  it('says who is asking: Zenodo refuses Node’s own User-Agent', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetch);
    startSoundModelDownload();
    await vi.waitFor(async () => expect((await soundModelState()).download.status).toBe('failed'));
    expect(fetch.mock.calls[0]).toEqual([
      expect.stringContaining('zenodo.org'),
      expect.objectContaining({ headers: { 'user-agent': expect.stringMatching(/^oizo\//) } }),
    ]);
  });
});
