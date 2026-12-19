import { existsSync, readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectionTable, settingTable, visitTable } from '../../server/database/schema';
import { serveVisitVideo } from '../../server/utils/detection-media';
import { serveRawExport } from '../../server/utils/video-export';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { copyDetectionImages, copyVisitClips, fillClipRecordings } from '../../server/utils/media-copy';
import { clipPath, detectionImagePath } from '../../server/utils/media-store';
import { purgeOldClips, purgeOldVisits } from '../../server/utils/retention';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { visitRecordings } from '../../server/utils/visit';
import { at, detection, emptyDatabase } from '../helpers';

const DAY = 24 * 3600;
let status = 200;
let recordingsStatus = 200;
const requested: string[] = [];

const fakeFrigate = vi.fn(async (input: URL) => {
  requested.push(input.pathname + input.search);
  if (input.pathname.endsWith('/recordings')) {
    const after = Number(input.searchParams.get('after'));
    return Response.json([{ start_time: after, end_time: after + 5 }], { status: recordingsStatus });
  }
  return new Response(`média ${input.pathname}`, { status });
});

const detections = () => useDrizzle().select().from(detectionTable).all();
const visits = () => useDrizzle().select().from(visitTable).all();

beforeEach(() => {
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
  emptyDatabase();
  status = 200;
  recordingsStatus = 200;
  requested.length = 0;
  vi.stubGlobal('fetch', fakeFrigate);
});

afterEach(() => vi.unstubAllGlobals());

describe('copie des images', () => {
  it('copie les trois images d’une détection terminée, une seule fois', async () => {
    ingestDetection(detection('1796747146.080924-abc', 0, 10));

    expect(await copyDetectionImages('http://frigate.test:5000')).toBe(1);
    expect(readFileSync(detectionImagePath('1796747146.080924-abc', 'snapshot.jpg')!, 'utf8')).toContain(
      'snapshot.jpg',
    );
    expect(existsSync(detectionImagePath('1796747146.080924-abc', 'crop.jpg')!)).toBe(true);
    expect(existsSync(detectionImagePath('1796747146.080924-abc', 'thumbnail.webp')!)).toBe(true);
    expect(detections()[0]!.mediaSavedAt).toBeInstanceOf(Date);
    // Scored as it is copied: here, Frigate's fake crop is no image.
    expect(detections()[0]!.photoScore).toBe(0);

    expect(await copyDetectionImages('http://frigate.test:5000')).toBe(0);
    // The event (for the bird's box), then the three images.
    expect(requested).toHaveLength(4);
  });

  it('attend la fin de la détection', async () => {
    ingestDetection(detection('en-cours', 0, null));
    expect(await copyDetectionImages('http://frigate.test:5000')).toBe(0);
    expect(requested).toHaveLength(0);
  });

  it('abandonne quand Frigate a déjà purgé l’événement', async () => {
    status = 404;
    ingestDetection(detection('perdue', 0, 10));

    await copyDetectionImages('http://frigate.test:5000');
    await copyDetectionImages('http://frigate.test:5000');

    // The event, then the first image.
    expect(requested).toHaveLength(2);
    expect(detections()[0]!.mediaSavedAt).toBeNull();
  });

  it('réessaie quand Frigate est injoignable, sans compter d’essai', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('hors ligne')));
    ingestDetection(detection('plus-tard', 0, 10));

    expect(await copyDetectionImages('http://frigate.test:5000')).toBe(0);
    expect(detections()[0]!.mediaAttempts).toBe(0);
  });
});

describe('copie des vidéos', () => {
  const NOW = at(DAY).getTime();

  it('copie la vidéo d’une visite terminée depuis un moment', async () => {
    ingestDetection(detection('a', 0, 10));

    expect(await copyVisitClips('http://frigate.test:5000', NOW)).toBe(1);
    expect(existsSync(clipPath(visits()[0]!.id))).toBe(true);
    expect(requested[0]).toMatch(/\/api\/mangeoire\/start\/.+\/end\/.+\/clip\.mp4$/);
    expect(await copyVisitClips('http://frigate.test:5000', NOW)).toBe(0);
  });

  it('attend que la visite soit posée', async () => {
    ingestDetection(detection('a', 0, 10));
    expect(await copyVisitClips('http://frigate.test:5000', at(60).getTime())).toBe(0);
  });

  it('recopie quand la visite change d’intervalle', async () => {
    ingestDetection(detection('a', 0, 10));
    await copyVisitClips('http://frigate.test:5000', NOW);
    useDrizzle()
      .update(visitTable)
      .set({ endedAt: at(30) })
      .run();

    expect(await copyVisitClips('http://frigate.test:5000', NOW)).toBe(1);
  });

  it('garde les enregistrements de la vidéo copiée, sans redemander à Frigate', async () => {
    ingestDetection(detection('a', 0, 10));
    await copyVisitClips('http://frigate.test:5000', NOW);

    const visit = visits()[0]!;
    expect(requested[1]).toMatch(/\/api\/mangeoire\/recordings\?/);
    expect(visit.clipRecordings).toHaveLength(1);

    requested.length = 0;
    const recordings = await visitRecordings({ ...visit, detections: [{ camera: { frigateName: 'mangeoire' } }] });
    expect(recordings).toEqual(visit.clipRecordings);
    expect(requested).toHaveLength(0);
  });

  it('demande à Frigate les enregistrements d’une vidéo pas encore copiée', async () => {
    saveSettings({ frigateUrl: 'http://frigate.test:5000' });
    ingestDetection(detection('a', 0, 10));

    const recordings = await visitRecordings({
      ...visits()[0]!,
      detections: [{ camera: { frigateName: 'mangeoire' } }],
    });
    expect(recordings).toHaveLength(1);
    expect(requested[0]).toMatch(/\/api\/mangeoire\/recordings\?/);
  });

  it('complète plus tard les enregistrements que Frigate n’a pas donnés à la copie', async () => {
    recordingsStatus = 500;
    ingestDetection(detection('a', 0, 10));
    await copyVisitClips('http://frigate.test:5000', NOW);
    expect(visits()[0]!.clipSavedAt).toBeInstanceOf(Date);
    expect(visits()[0]!.clipRecordings).toBeNull();

    // Still unreachable: kept for the next run.
    expect(await fillClipRecordings('http://frigate.test:5000')).toBe(0);
    recordingsStatus = 200;
    expect(await fillClipRecordings('http://frigate.test:5000')).toBe(1);
    expect(visits()[0]!.clipRecordings).toHaveLength(1);
    expect(await fillClipRecordings('http://frigate.test:5000')).toBe(0);
  });

  it('ne copie rien si c’est désactivé', async () => {
    saveSettings({ saveClips: false });
    ingestDetection(detection('a', 0, 10));
    expect(await copyVisitClips('http://frigate.test:5000', NOW)).toBe(0);
  });
});

describe('export de la vidéo sans overlay', () => {
  const event = { req: { headers: new Headers() } } as never;
  const camera = { camera: { frigateName: 'mangeoire' } };
  const visit = () => ({ ...visits()[0]!, detections: [camera] });

  it('donne la copie comme fichier à garder', async () => {
    ingestDetection(detection('a', 0, 10));
    await copyVisitClips('http://frigate.test:5000', at(DAY).getTime());
    requested.length = 0;

    const response = await serveRawExport(event, visit());
    expect(response.headers.get('content-disposition')).toBe('attachment');
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(await response.text()).toMatch(/clip\.mp4$/);
    expect(requested).toEqual([]);
  });

  it('la demande à Frigate tant qu’elle n’est pas copiée', async () => {
    saveSettings({ frigateUrl: 'http://frigate.test:5000' });
    ingestDetection(detection('a', 0, 10));

    const response = await serveRawExport(event, visit());
    expect(response.headers.get('content-disposition')).toBe('attachment');
    expect(requested[0]).toMatch(/\/api\/mangeoire\/start\/.+\/end\/.+\/clip\.mp4$/);
  });

  it('n’est pas donnée par la route de lecture, que les liens partagés ont aussi', () => {
    ingestDetection(detection('a', 0, 10));
    expect(() => serveVisitVideo(event, visit(), 'export.mp4')).toThrow(expect.objectContaining({ status: 404 }));
  });

  it('refuse une visite en cours', async () => {
    ingestDetection(detection('a', 0, 10));
    await expect(serveRawExport(event, { ...visit(), endedAt: null })).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('rétention des médias', () => {
  it('supprime les images avec la visite', async () => {
    ingestDetection(detection('1796747146.080924-old', 0, 10));
    await copyDetectionImages('http://frigate.test:5000');
    saveSettings({ retentionDays: 7 });

    expect(purgeOldVisits(at(10 * DAY).getTime())).toBe(1);
    expect(existsSync(detectionImagePath('1796747146.080924-old', 'snapshot.jpg')!)).toBe(false);
  });

  it('supprime les vieilles vidéos sauf celles des favoris et des visites confirmées', async () => {
    ingestDetection(detection('a', 0, 10));
    ingestDetection(detection('b', 3600, 3610));
    ingestDetection(detection('c', 7200, 7210));
    await copyVisitClips('http://frigate.test:5000', at(DAY).getTime());
    const [plain, favorite, reviewed] = visits();
    useDrizzle().update(visitTable).set({ favoriteAt: new Date() }).where(eq(visitTable.id, favorite!.id)).run();
    useDrizzle().update(detectionTable).set({ reviewedAt: new Date() }).where(eq(detectionTable.id, 'c')).run();

    saveSettings({ clipRetentionDays: 7 });
    expect(purgeOldClips(at(10 * DAY).getTime())).toBe(1);
    expect(existsSync(clipPath(plain!.id))).toBe(false);
    expect(existsSync(clipPath(favorite!.id))).toBe(true);
    expect(existsSync(clipPath(reviewed!.id))).toBe(true);
    expect(visits().find(visit => visit.id === plain!.id)!.clipRecordings).toBeNull();

    // Not copied again from Frigate, which might still have it.
    expect(await copyVisitClips('http://frigate.test:5000', at(10 * DAY).getTime())).toBe(0);
  });
});
