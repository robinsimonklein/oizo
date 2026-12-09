import { afterEach, describe, expect, it, vi } from 'vitest';
import { backfillDetections } from '../../server/utils/backfill';
import { fetchDetections, frigateEndpoint, parseDetection } from '../../server/utils/frigate';
import { emptyDatabase, visits } from '../helpers';

const message = (after: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'end',
    after: {
      id: 'a',
      camera: 'mangeoire',
      label: 'bird',
      top_score: 0.84,
      start_time: 1_000.5,
      end_time: 1_010,
      has_snapshot: true,
      has_clip: true,
      ...after,
    },
  });

afterEach(() => vi.unstubAllGlobals());

describe('messages MQTT', () => {
  it('lit une détection d’oiseau', () => {
    expect(parseDetection(message())).toEqual({
      frigateId: 'a',
      camera: 'mangeoire',
      startedAt: new Date(1_000_500),
      endedAt: new Date(1_010_000),
      score: 0.84,
      hasSnapshot: true,
      hasClip: true,
    });
  });

  it('laisse la fin vide tant que l’oiseau est suivi', () => {
    expect(parseDetection(message({ end_time: null }))?.endedAt).toBeNull();
  });

  it.each([
    ['un autre objet', message({ label: 'cat' })],
    ['un faux positif', message({ false_positive: true })],
    ['un message incomplet', '{"type":"end"}'],
    ['du texte', 'online'],
  ])('ignore %s', (_, payload) => {
    expect(parseDetection(payload)).toBeNull();
  });
});

describe('API de Frigate', () => {
  const event = (index: number) => ({
    id: `e${index}`,
    camera: 'mangeoire',
    label: 'bird',
    start_time: index * 100,
    end_time: index * 100 + 5,
    has_snapshot: true,
    has_clip: true,
  });

  // Like Frigate: from most recent to oldest, 100 per page.
  const fakeEvents = (count: number) =>
    vi.fn(async (url: URL) => {
      const before = Number(url.searchParams.get('before') ?? Infinity);
      const after = Number(url.searchParams.get('after') ?? -Infinity);
      const page = Array.from({ length: count }, (_, index) => event(count - index))
        .filter(item => item.start_time < before && item.start_time > after)
        .slice(0, 100);
      return Response.json(page);
    });

  it('accepte une adresse avec ou sans barre finale', () => {
    expect(frigateEndpoint('http://hub:5000', 'api/events').href).toBe('http://hub:5000/api/events');
    expect(frigateEndpoint('http://hub:5000/', 'api/events').href).toBe('http://hub:5000/api/events');
  });

  it('remonte toutes les pages, de la plus ancienne à la plus récente', async () => {
    vi.stubGlobal('fetch', fakeEvents(150));

    const detections = await fetchDetections('http://hub:5000');

    expect(detections).toHaveLength(150);
    expect(detections[0]!.frigateId).toBe('e1');
    expect(detections.at(-1)!.frigateId).toBe('e150');
  });

  it('rejoue l’historique sans créer de doublon', async () => {
    emptyDatabase();
    vi.stubGlobal('fetch', fakeEvents(3));

    await backfillDetections('http://hub:5000');
    await backfillDetections('http://hub:5000');

    expect(await visits()).toHaveLength(3);
  });
});
