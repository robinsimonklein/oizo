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

  it('demande à Frigate l’image recadrée sur l’oiseau', async () => {
    ingestDetection(detection('a', 0, 10));
    predict('a', 'Pie bavarde', 0.9);
    await identifyPending();

    expect(String(fakeFrigate.mock.calls[0]![0])).toBe('http://frigate.test:5000/api/events/a/snapshot.jpg?crop=1');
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
    expect(fakeFrigate).toHaveBeenCalledTimes(1);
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

    expect(fakeFrigate).toHaveBeenCalledTimes(3);
    expect(stored()[0]!.identificationAttempts).toBe(3);
  });
});
