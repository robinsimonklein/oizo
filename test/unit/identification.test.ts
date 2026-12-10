import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import species from '../../server/database/species.json';
import { detectionTable } from '../../server/database/schema';
import { classifyBird } from '../../server/utils/classifier';
import { useDrizzle } from '../../server/utils/drizzle';
import { identifyPending } from '../../server/utils/identification';
import { ingestDetection } from '../../server/utils/ingest';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { classOf, detection, emptyDatabase, visits } from '../helpers';

vi.mock('../../server/utils/classifier', () => ({ classifyBird: vi.fn() }));

// The image returned by the fake Frigate contains the detection's identifier: the fake model finds its way from it.
const predictions = new Map<string, { index: number; score: number }>();
const subLabels: { url: string; body: unknown }[] = [];
let snapshotStatus = 200;

const fakeFrigate = vi.fn(async (input: URL, init?: RequestInit) => {
  if (init?.method === 'POST') {
    subLabels.push({ url: input.pathname, body: JSON.parse(String(init.body)) });
    return new Response('{}');
  }
  const id = input.pathname.split('/')[3]!;
  return new Response(id, { status: snapshotStatus });
});

const predict = (id: string, frenchName: string, score: number) =>
  predictions.set(id, { index: classOf(frenchName), score });

const stored = () => useDrizzle().select().from(detectionTable).all();

beforeEach(() => {
  emptyDatabase();
  predictions.clear();
  subLabels.length = 0;
  snapshotStatus = 200;
  fakeFrigate.mockClear();
  vi.stubGlobal('fetch', fakeFrigate);
  vi.mocked(classifyBird).mockImplementation(async image => predictions.get(image.toString())!);
});

afterEach(() => vi.unstubAllGlobals());

describe('identification', () => {
  it('nomme la visite et écrit le sous-label dans Frigate', async () => {
    ingestDetection(detection('a', 0, 10));
    predict('a', 'Pie bavarde', 0.9123);

    expect(await identifyPending()).toBe(1);

    expect(await visits()).toMatchObject([{ species: 'Pie bavarde', score: 0.9123 }]);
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
      expect(await visits()).toMatchObject([{ species: 'Pie bavarde' }]);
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
      return { index: classOf(dominant.b > dominant.r ? 'Mésange bleue' : 'Mésange charbonnière'), score: 0.9 };
    });

    ingestDetection(detection('bleu', 0, 30));
    ingestDetection(detection('jaune', 5, 30));
    await identifyPending();

    expect(await visits()).toMatchObject([
      { species: 'Mésange bleue', detections: ['bleu'] },
      { species: 'Mésange charbonnière', detections: ['jaune'] },
    ]);
    expect(stored().find(item => item.id === 'bleu')!.box).toEqual(boxes.bleu);
    // The clean snapshot, cropped here.
    expect(requested).toContain('/api/events/bleu/snapshot.jpg?bbox=0&timestamp=0');
  });

  it('ne retient pas une espèce sous le seuil de 40 %', async () => {
    ingestDetection(detection('a', 0, 10));
    predict('a', 'Pie bavarde', 0.39);
    await identifyPending();

    expect(await visits()).toMatchObject([{ species: null, score: null }]);
    expect(stored()[0]!.identifiedAt).not.toBeNull();
    expect(subLabels).toEqual([]);
  });

  it('ignore la classe « Unknown » du modèle', async () => {
    ingestDetection(detection('a', 0, 10));
    predictions.set('a', { index: species.findIndex(label => label.en === 'Unknown'), score: 0.99 });
    await identifyPending();

    expect(await visits()).toMatchObject([{ species: null }]);
  });

  it('sépare la visite quand deux espèces sûres s’y croisent, en gardant son adresse', async () => {
    ingestDetection(detection('a', 0, 30));
    ingestDetection(detection('b', 5, 20));
    ingestDetection(detection('c', 40, 50));
    const [before] = await visits();

    predict('a', 'Pie bavarde', 0.9);
    predict('b', 'Geai des chênes', 0.9);
    predict('c', 'Pie bavarde', 0.8);
    await identifyPending();

    const after = await visits();
    expect(after).toMatchObject([
      { species: 'Pie bavarde', detections: ['a', 'c'] },
      { species: 'Geai des chênes', detections: ['b'] },
    ]);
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

  it('s’arrête après trois échecs', async () => {
    ingestDetection(detection('a', 0, 10));
    snapshotStatus = 500;

    for (let i = 0; i < 4; i++) await identifyPending();

    // Three attempts, each reading the event (for its box) then its image.
    expect(fakeFrigate).toHaveBeenCalledTimes(6);
    expect(stored()[0]!.identificationAttempts).toBe(3);
  });
});
