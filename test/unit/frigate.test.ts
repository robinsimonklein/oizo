import { afterEach, describe, expect, it, vi } from 'vitest';
import { backfillDetections } from '../../server/utils/backfill';
import { fetchDetections, frigateEndpoint, parseDetection } from '../../server/utils/frigate';
import { ingestDetection } from '../../server/utils/ingest';
import { detection, emptyDatabase, visits } from '../helpers';

// 8 December 2026, 10 am UTC.
const T = 1_796_724_000;

const message = (after: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'end',
    after: {
      id: 'a',
      camera: 'mangeoire',
      label: 'bird',
      top_score: 0.84,
      start_time: T + 0.5,
      end_time: T + 10,
      frame_time: T + 6,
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
      startedAt: new Date((T + 0.5) * 1000),
      endedAt: new Date((T + 10) * 1000),
      lastSeenAt: new Date((T + 6) * 1000),
      score: 0.84,
      hasSnapshot: true,
      hasClip: true,
    });
  });

  it('keeps where a bird gone without an image was last seen, only for that one', () => {
    const box = [587, 367, 830, 595];
    expect(parseDetection(message({ box, has_snapshot: false }))).toMatchObject({ lastBox: box, hasSnapshot: false });
    expect(parseDetection(message({ box }))).not.toHaveProperty('lastBox');
    expect(parseDetection(message({ box: 'none', has_snapshot: false }))?.lastBox).toBeNull();
  });

  it('laisse la fin vide tant que l’oiseau est suivi', () => {
    expect(parseDetection(message({ end_time: null }))?.endedAt).toBeNull();
  });

  it.each([
    ['before the start', { frame_time: T }],
    ['after the end', { frame_time: T + 11 }],
    ['missing', { frame_time: null }],
  ])('ignores a last frame %s', (_, after) => {
    expect(parseDetection(message(after))?.lastSeenAt).toBeNull();
  });

  it.each([
    ['un autre objet', message({ label: 'cat' })],
    ['un faux positif', message({ false_positive: true })],
    ['un message incomplet', '{"type":"end"}'],
    ['du texte', 'online'],
    ['a start before Frigate existed', message({ start_time: 1, end_time: 4_102_444_800 })],
    ['a start far in the future', message({ start_time: 4_102_444_800, end_time: 4_102_444_810 })],
    ['an end before its start', message({ end_time: T - 10 })],
    ['a detection of more than 12 hours', message({ end_time: T + 13 * 3600 })],
    ['an identifier that is a path', message({ id: '..' })],
    ['an overlong identifier', message({ id: 'a'.repeat(200) })],
  ])('ignore %s', (_, payload) => {
    expect(parseDetection(payload)).toBeNull();
  });
});

describe('API de Frigate', () => {
  const event = (index: number) => ({
    id: `e${index}`,
    camera: 'mangeoire',
    label: 'bird',
    start_time: T + index * 100,
    end_time: T + index * 100 + 5,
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

  it('catches up from before the outage, whatever arrived while Frigate did not answer', async () => {
    emptyDatabase();
    const frigate = fakeEvents(60);
    vi.stubGlobal('fetch', frigate);
    ingestDetection(
      detection('known', 0, 5, { startedAt: new Date((T + 50) * 1000), endedAt: new Date((T + 55) * 1000) }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 502 })),
    );
    await expect(backfillDetections('http://hub:5000')).rejects.toThrow('502');
    // Through MQTT, hours after the outage began.
    ingestDetection(
      detection('live', 0, 5, { startedAt: new Date((T + 5_950) * 1000), endedAt: new Date((T + 5_955) * 1000) }),
    );

    vi.stubGlobal('fetch', frigate);
    expect(await backfillDetections('http://hub:5000')).toBe(60);
    // Caught up: the next time starts from the last bird, an hour of margin included.
    expect(await backfillDetections('http://hub:5000')).toBeLessThan(50);
  });
});
