import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectionTable, speciesTable } from '../../server/database/schema';
import { classifyBird } from '../../server/utils/classifier';
import { eq } from 'drizzle-orm';
import { resetRecordingShifts } from '../../server/utils/bird-image';
import { useDrizzle } from '../../server/utils/drizzle';
import { identificationQueue, identifyPending } from '../../server/utils/identification';
import { ingestDetection } from '../../server/utils/ingest';
import { giveAnotherTry, pendingRetries } from '../../server/utils/retries';
import type { Prediction } from '../../server/utils/prediction';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { at, detection, emptyDatabase, englishOf, visits } from '../helpers';

vi.mock('../../server/utils/classifier', () => ({ classifyBird: vi.fn() }));

// The image returned by the fake Frigate contains the detection's identifier: the fake model finds its way from it.
const predictions = new Map<string, Prediction>();
const subLabels: { url: string; body: unknown }[] = [];
let snapshotStatus = 200;
// Events whose images Frigate no longer has.
const gone = new Set<string>();

const fakeFrigate = vi.fn(async (input: URL, init?: RequestInit) => {
  if (init?.method === 'POST') {
    subLabels.push({ url: input.pathname, body: JSON.parse(String(init.body)) });
    return new Response('{}');
  }
  const id = input.pathname.split('/')[3]!;
  return new Response(id, { status: gone.has(id) ? 404 : snapshotStatus });
});

const predict = (id: string, frenchName: string, score: number) =>
  predictions.set(id, { species: englishOf(frenchName), score });

const stored = () => useDrizzle().select().from(detectionTable).all();

beforeEach(() => {
  emptyDatabase();
  resetRecordingShifts();
  predictions.clear();
  subLabels.length = 0;
  snapshotStatus = 200;
  gone.clear();
  fakeFrigate.mockClear();
  vi.stubGlobal('fetch', fakeFrigate);
  vi.mocked(classifyBird).mockImplementation(async image => [predictions.get(image.toString())!]);
});

afterEach(() => vi.unstubAllGlobals());

describe('identification', () => {
  it('names the bird and writes the sub-label in Frigate', async () => {
    ingestDetection(detection('a', 0, 10));
    predict('a', 'Pie bavarde', 0.9123);

    expect(await identifyPending()).toBe(1);

    expect(await visits()).toMatchObject([{ species: ['Pie bavarde'] }]);
    expect(stored()[0]!.speciesScore).toBe(0.9123);
    expect(subLabels).toEqual([
      { url: '/api/events/a/sub_label', body: { subLabel: 'Eurasian magpie', subLabelScore: 0.91 } },
    ]);
  });

  it('n’écrit rien dans Frigate quand il est en lecture seule', async () => {
    saveSettings({ frigateReadOnly: true });
    try {
      ingestDetection(detection('a', 0, 10));
      predict('a', 'Pie bavarde', 0.9);

      expect(await identifyPending()).toBe(1);

      // Identified in the application, but Frigate only received the read of the image.
      expect(await visits()).toMatchObject([{ species: ['Pie bavarde'] }]);
      expect(subLabels).toEqual([]);
    } finally {
      saveSettings({ frigateReadOnly: false });
      resetSettingsCache();
    }
  });

  it('demande à Frigate son image recadrée quand l’événement ne donne pas de boîte', async () => {
    ingestDetection(detection('a', 0, 10));
    predict('a', 'Pie bavarde', 0.9);
    await identifyPending();

    // Reads only: the sub-label written afterwards is not part of it.
    const reads = fakeFrigate.mock.calls.filter(([, init]) => init?.method !== 'POST');
    expect(reads.map(([url]) => String(url))).toEqual([
      'http://frigate.test:5000/api/events/a',
      'http://frigate.test:5000/api/events/a/snapshot.jpg?crop=1',
    ]);
  });

  it('identifie chaque oiseau sur sa propre boîte, et la garde', async () => {
    // A 640×360 snapshot: a blue bird on the left, a yellow one on the right.
    const snapshot = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#808080' } })
      .composite([
        { input: { create: { width: 60, height: 60, channels: 3, background: '#0000ff' } }, left: 100, top: 150 },
        { input: { create: { width: 60, height: 60, channels: 3, background: '#ffff00' } }, left: 480, top: 150 },
      ])
      .jpeg()
      .toBuffer();
    const boxes: Record<string, number[]> = {
      bleu: [100 / 640, 150 / 360, 60 / 640, 60 / 360],
      jaune: [480 / 640, 150 / 360, 60 / 640, 60 / 360],
    };
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL, init?: RequestInit) => {
        if (init?.method === 'POST') return new Response('{}');
        requested.push(input.pathname + input.search);
        const [, , , id, image] = input.pathname.split('/');
        return image ? new Response(new Uint8Array(snapshot)) : Response.json({ id, data: { box: boxes[id!] } });
      }),
    );
    // The fake model tells the birds apart by the dominant color of what it is shown.
    vi.mocked(classifyBird).mockImplementation(async image => {
      const { dominant } = await sharp(image).stats();
      return [{ species: englishOf(dominant.b > dominant.r ? 'Mésange bleue' : 'Mésange charbonnière'), score: 0.9 }];
    });

    ingestDetection(detection('bleu', 0, 30));
    ingestDetection(detection('jaune', 5, 30));
    await identifyPending();

    expect(await visits()).toMatchObject([
      { species: ['Mésange bleue', 'Mésange charbonnière'], detections: ['bleu', 'jaune'] },
    ]);
    expect(stored().find(item => item.id === 'bleu')!.box).toEqual(boxes.bleu);
    // The clean snapshot, cropped here.
    expect(requested).toContain('/api/events/bleu/snapshot-clean.webp');
  });

  it('recadre sur l’image de l’enregistrement qui correspond à l’instantané, sinon sur sa copie propre', async () => {
    // A bird on a gray background, at a scale of the detection stream's 640×360.
    const image = (scale: number, left: number) =>
      sharp({ create: { width: 640 * scale, height: 360 * scale, channels: 3, background: '#808080' } })
        .composite([
          {
            input: { create: { width: 60 * scale, height: 60 * scale, channels: 3, background: '#0000ff' } },
            left: left * scale,
            top: 150 * scale,
          },
        ])
        .jpeg()
        .toBuffer();
    // The recording runs half a second late: at the snapshot's time, the bird has already moved on.
    const [clean, late, matching] = await Promise.all([image(1, 100), image(2, 400), image(2, 100)]);
    const box = [100 / 640, 150 / 360, 60 / 640, 60 / 360];
    const requested: string[] = [];
    let recordings = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL, init?: RequestInit) => {
        if (init?.method === 'POST') return new Response('{}');
        const path = input.pathname + input.search;
        requested.push(path);
        if (/^\/api\/events\/[abc]$/.test(path))
          return Response.json({ data: { box, snapshot_frame_time: 1_765_000_000.5 } });
        if (path.startsWith('/api/mangeoire/recordings/')) {
          if (!recordings) return new Response('', { status: 404 });
          return new Response(new Uint8Array(path.includes('/1765000000/') ? matching : late));
        }
        // Frigate 0.16: only the PNG clean copy.
        if (path.endsWith('snapshot-clean.png')) return new Response(new Uint8Array(clean));
        return new Response('', { status: 404 });
      }),
    );
    const sizes: number[] = [];
    vi.mocked(classifyBird).mockImplementation(async picture => {
      sizes.push((await sharp(picture).metadata()).width!);
      return [{ species: englishOf('Mésange bleue'), score: 0.9 }];
    });

    ingestDetection(detection('a', 0, 2));
    await identifyPending();
    expect(stored()[0]!.snapshotAt).toEqual(new Date(1_765_000_000_500));
    // The recording's frame half a second earlier is the snapshot's: cropped at its resolution.
    expect(requested).toContain('/api/mangeoire/recordings/1765000000.5/snapshot.jpg');
    expect(requested).toContain('/api/mangeoire/recordings/1765000000/snapshot.jpg');
    expect(sizes[0]).toBe(Math.round(120 * 1.3));

    // The shift found is tried first for the next bird.
    requested.length = 0;
    ingestDetection(detection('b', 100, 102));
    await identifyPending();
    expect(requested.filter(path => path.includes('/recordings/'))).toEqual([
      '/api/mangeoire/recordings/1765000000/snapshot.jpg',
    ]);

    // Without recordings, the clean copy.
    recordings = false;
    ingestDetection(detection('c', 200, 202));
    await identifyPending();
    expect(sizes.at(-1)).toBe(Math.round(60 * 1.3));
    expect(requested).toContain('/api/events/c/snapshot-clean.png');
  });

  it('ne recadre pas sur un enregistrement d’où l’oiseau est parti, même quand le décor y est le même', async () => {
    // Sky and grass, and a bird as bright as the grass: in grey, a frame without it is almost the same.
    const image = (scale: number, bird: boolean) =>
      sharp({ create: { width: 640 * scale, height: 360 * scale, channels: 3, background: '#2e6b2e' } })
        .composite([
          {
            input: { create: { width: 640 * scale, height: 180 * scale, channels: 3, background: '#d8dde2' } },
            left: 0,
            top: 0,
          },
          ...(bird
            ? [
                {
                  input: { create: { width: 40 * scale, height: 30 * scale, channels: 3, background: '#7d4428' } },
                  left: 110 * scale,
                  top: 185 * scale,
                },
              ]
            : []),
        ])
        .jpeg()
        .toBuffer();
    const [clean, empty] = await Promise.all([image(1, true), image(2, false)]);
    const box = [100 / 640, 160 / 360, 60 / 640, 60 / 360];
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL, init?: RequestInit) => {
        if (init?.method === 'POST') return new Response('{}');
        const path = input.pathname + input.search;
        requested.push(path);
        if (path === '/api/events/a') return Response.json({ data: { box, snapshot_frame_time: 1_765_000_000.5 } });
        // The bird has flown off in every frame of the recording.
        if (path.startsWith('/api/mangeoire/recordings/')) return new Response(new Uint8Array(empty));
        if (path.endsWith('snapshot-clean.webp')) return new Response(new Uint8Array(clean));
        return new Response('', { status: 404 });
      }),
    );
    const sizes: number[] = [];
    vi.mocked(classifyBird).mockImplementation(async picture => {
      sizes.push((await sharp(picture).metadata()).width!);
      return [{ species: englishOf('Mésange bleue'), score: 0.9 }];
    });

    ingestDetection(detection('a', 0, 2));
    await identifyPending();
    // Every half second, then the quarters between them, then the clean snapshot, at its own resolution.
    expect(requested.filter(path => path.includes('/recordings/'))).toEqual([
      '/api/mangeoire/recordings/1765000000.5/snapshot.jpg',
      '/api/mangeoire/recordings/1765000000/snapshot.jpg',
      '/api/mangeoire/recordings/1764999999.5/snapshot.jpg',
      '/api/mangeoire/recordings/1765000000.25/snapshot.jpg',
      '/api/mangeoire/recordings/1764999999.75/snapshot.jpg',
    ]);
    expect(sizes[0]).toBe(Math.round(60 * 1.3));
  });

  it('ne retient pas une espèce sous le seuil de 40 %', async () => {
    ingestDetection(detection('a', 0, 10));
    predict('a', 'Pie bavarde', 0.39);
    await identifyPending();

    expect(await visits()).toMatchObject([{ species: [] }]);
    expect(stored()[0]!.identifiedAt).not.toBeNull();
    expect(subLabels).toEqual([]);
  });

  it('garde les meilleures propositions du modèle, même sous le seuil', async () => {
    ingestDetection(detection('a', 0, 10));
    vi.mocked(classifyBird).mockResolvedValueOnce([
      { species: englishOf('Pie bavarde'), score: 0.35 },
      { species: englishOf('Geai des chênes'), score: 0.3 },
      { species: null, score: 0.2 },
      { species: englishOf('Corneille noire'), score: 0.01 },
    ]);
    await identifyPending();

    const speciesId = (name: string) =>
      useDrizzle().select().from(speciesTable).where(eq(speciesTable.frenchName, name)).get()!.id;
    expect(stored()[0]).toMatchObject({
      speciesId: null,
      alternatives: [
        { speciesId: speciesId('Pie bavarde'), score: 0.35 },
        { speciesId: speciesId('Geai des chênes'), score: 0.3 },
      ],
    });
  });

  describe('when the model hesitates', () => {
    const hesitate = (first: number, second: number) =>
      vi.mocked(classifyBird).mockResolvedValueOnce([
        { species: englishOf('Geai des chênes'), score: first },
        { species: englishOf('Pie bavarde'), score: second },
      ]);

    // Ten visits of magpies and one of a robin, the model being sure, each in its own visit.
    const pastVisits = async () => {
      for (let i = 0; i < 11; i++) {
        ingestDetection(detection(`past-${i}`, i * 1000, i * 1000 + 10));
        predict(`past-${i}`, i === 10 ? 'Rougegorge familier' : 'Pie bavarde', 0.9);
      }
      await identifyPending();
      subLabels.length = 0;
    };

    it('suggests the species the site knows, to review with the score of the model', async () => {
      await pastVisits();
      ingestDetection(detection('a', 20_000, 20_010));
      hesitate(0.45, 0.35);
      await identifyPending();

      expect((await visits()).at(-1)).toMatchObject({ species: ['Pie bavarde'] });
      const bird = stored().find(item => item.id === 'a')!;
      expect(bird.speciesScore).toBe(0.35);
      // What the model saw is kept as it said it.
      expect(bird.alternatives!.map(item => item.score)).toEqual([0.45, 0.35]);
      expect(subLabels[0]!.body).toEqual({ subLabel: 'Eurasian magpie', subLabelScore: 0.35 });
    });

    it('does not replace a new species the model is sure of', async () => {
      await pastVisits();
      ingestDetection(detection('a', 20_000, 20_010));
      hesitate(0.7, 0.29);
      await identifyPending();

      expect((await visits()).at(-1)).toMatchObject({ species: ['Geai des chênes'] });
    });

    it('does not count an unconfirmed suggestion as a sighting', async () => {
      for (let i = 0; i < 10; i++) {
        ingestDetection(detection(`past-${i}`, i * 1000, i * 1000 + 10));
        predict(`past-${i}`, i === 9 ? 'Rougegorge familier' : 'Pie bavarde', 0.6);
      }
      await identifyPending();
      ingestDetection(detection('a', 20_000, 20_010));
      hesitate(0.45, 0.35);
      await identifyPending();

      expect((await visits()).at(-1)).toMatchObject({ species: ['Geai des chênes'] });
    });
  });

  it('ignore la classe « Unknown » du modèle', async () => {
    ingestDetection(detection('a', 0, 10));
    predictions.set('a', { species: null, score: 0.99 });
    await identifyPending();

    expect(await visits()).toMatchObject([{ species: [] }]);
  });

  it('keeps every species in the visit, and its address', async () => {
    ingestDetection(detection('a', 0, 30));
    ingestDetection(detection('b', 5, 20));
    ingestDetection(detection('c', 40, 50));
    const [before] = await visits();

    predict('a', 'Pie bavarde', 0.9);
    predict('b', 'Geai des chênes', 0.9);
    predict('c', 'Pie bavarde', 0.8);
    await identifyPending();

    const after = await visits();
    expect(after).toMatchObject([{ species: ['Pie bavarde', 'Geai des chênes'], detections: ['a', 'b', 'c'] }]);
    expect(after[0]!.id).toBe(before!.id);
  });

  it('attend la fin de la détection', async () => {
    ingestDetection(detection('a', 0, null));

    expect(await identifyPending()).toBe(0);
    expect(fakeFrigate).not.toHaveBeenCalled();
  });

  it('abandonne quand Frigate n’a plus l’image', async () => {
    ingestDetection(detection('a', 0, 10));
    snapshotStatus = 404;

    expect(await identifyPending()).toBe(1);
    expect(await identifyPending()).toBe(0);
    // The event (for its box), then its image: nothing more once it is gone.
    expect(fakeFrigate).toHaveBeenCalledTimes(2);
  });

  it('ne compte pas d’essai quand Frigate est injoignable', async () => {
    ingestDetection(detection('a', 0, 10));
    fakeFrigate.mockRejectedValueOnce(new TypeError('fetch failed'));

    expect(await identifyPending()).toBe(0);
    expect(stored()[0]).toMatchObject({ identifiedAt: null, identificationAttempts: 0 });
  });

  it('tries again later and later, then gives up until asked again', async () => {
    ingestDetection(detection('a', 0, 10));
    snapshotStatus = 500;
    const minutes = (count: number) => T0 + count * 60_000;
    const T0 = at(100).getTime();

    await identifyPending(minutes(0));
    // Not before a minute, then ten more.
    await identifyPending(minutes(0.5));
    expect(stored()[0]!.identificationAttempts).toBe(1);
    await identifyPending(minutes(1));
    await identifyPending(minutes(5));
    expect(stored()[0]!.identificationAttempts).toBe(2);
    expect(pendingRetries('identify', at(100).getTime())).toEqual({ retrying: 1, abandoned: 0 });
    await identifyPending(minutes(11));
    // Its visit no longer waits for it, though it is still tried.
    expect(identificationQueue()).toBe(0);
    await identifyPending(minutes(131));
    await identifyPending(minutes(131 + 24 * 60));
    expect(pendingRetries('identify', at(100).getTime())).toEqual({ retrying: 0, abandoned: 1 });
    await identifyPending(minutes(100_000));
    expect(stored()[0]!.identificationAttempts).toBe(5);

    snapshotStatus = 200;
    predict('a', 'Pie bavarde', 0.9);
    giveAnotherTry('identify', at(100).getTime());
    expect(await identifyPending()).toBe(1);
    expect(pendingRetries('identify', at(100).getTime())).toEqual({ retrying: 0, abandoned: 0 });
  });

  it('does not try again a bird removed or named by hand since', async () => {
    ingestDetection(detection('a', 0, 10));
    snapshotStatus = 500;
    await identifyPending();
    useDrizzle().update(detectionTable).set({ dismissedAt: new Date() }).run();

    expect(pendingRetries('identify', at(100).getTime())).toEqual({ retrying: 0, abandoned: 0 });
    giveAnotherTry('identify', at(100).getTime());
    expect(stored()[0]!.identificationAttempts).toBe(1);
  });
});
