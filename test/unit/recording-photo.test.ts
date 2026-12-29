import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectionTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { detectionImagePath } from '../../server/utils/media-store';
import { relativeBox, takeMissingPhotos } from '../../server/utils/recording-photo';
import { at, detection, emptyDatabase } from '../helpers';

const FRIGATE = 'http://frigate.test:5000';
const NOW = at(60).getTime();
const DETECT = { width: 640, height: 360 };
const lastBox: [number, number, number, number] = [160, 90, 320, 180];

const frame = (bird: boolean) => {
  const scene = sharp({ create: { width: 1280, height: 720, channels: 3, background: '#7a9' } });
  const square = { create: { width: 320, height: 180, channels: 3 as const, background: '#24c' } };
  return (bird ? scene.composite([{ input: square, left: 320, top: 180 }]) : scene).jpeg().toBuffer();
};

// When the recording shows the bird, in seconds.
let there: [number, number] = [0, 0];
let recorded = true;

const row = () => useDrizzle().select().from(detectionTable).get()!;

beforeEach(() => {
  emptyDatabase();
  recorded = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL) => {
      if (input.pathname === '/api/config') return Response.json({ cameras: { mangeoire: { detect: DETECT } } });
      const time = Number(/recordings\/([\d.]+)\/snapshot/.exec(input.pathname)?.[1]);
      if (!recorded || !time) return new Response('', { status: 404 });
      const seconds = time - at(0).getTime() / 1000;
      return new Response(new Uint8Array(await frame(seconds >= there[0] && seconds <= there[1])));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('photo taken from the recording', () => {
  it('reads the box in pixels of the detection stream', () => {
    expect(relativeBox(lastBox, DETECT)).toEqual([0.25, 0.25, 0.25, 0.25]);
    // Cut at the edge of the image.
    const [x, y, width, height] = relativeBox([600, 300, 700, 400], DETECT)!;
    expect(x + width).toBeCloseTo(1);
    expect(y + height).toBeCloseTo(1);
    expect(relativeBox([10, 10, 10, 10], DETECT)).toBeNull();
  });

  it('takes the frame that shows the bird, just before Frigate saw it', async () => {
    there = [8.9, 9.6];
    ingestDetection(detection('a', 10, 10, { hasSnapshot: false, lastSeenAt: at(10), lastBox }));
    expect(await takeMissingPhotos(FRIGATE, NOW)).toBe(1);

    expect(row()).toMatchObject({ hasSnapshot: true, box: [0.25, 0.25, 0.25, 0.25], snapshotAt: at(10) });
    expect(row().mediaSavedAt).toBeInstanceOf(Date);
    for (const name of ['snapshot.jpg', 'crop.jpg', 'thumbnail.webp'] as const)
      expect(existsSync(detectionImagePath('a', name)!)).toBe(true);
    // The bird's blue at its center, not the scene's green.
    const { data, info } = await sharp(detectionImagePath('a', 'crop.jpg')!)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const center = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
    expect(data[center + 2]).toBeGreaterThan(data[center + 1]!);

    expect(await takeMissingPhotos(FRIGATE, NOW)).toBe(0);
  });

  it('keeps no photo of the empty scene, and tries again later', async () => {
    there = [0, 0];
    ingestDetection(detection('b', 10, 10, { hasSnapshot: false, lastSeenAt: at(10), lastBox }));
    expect(await takeMissingPhotos(FRIGATE, NOW)).toBe(0);
    expect(row()).toMatchObject({ hasSnapshot: false, mediaAttempts: 1 });
    expect(row().mediaRetryAt!.getTime()).toBeGreaterThan(NOW);
  });

  it('does without recordings', async () => {
    recorded = false;
    ingestDetection(detection('c', 10, 10, { hasSnapshot: false, lastSeenAt: at(10), lastBox }));
    expect(await takeMissingPhotos(FRIGATE, NOW)).toBe(0);
    expect(row().hasSnapshot).toBe(false);
  });

  it('leaves alone a bird without a known place, or just gone', async () => {
    ingestDetection(detection('d', 10, 10, { hasSnapshot: false }));
    ingestDetection(detection('e', 55, 55, { hasSnapshot: false, lastBox }));
    expect(await takeMissingPhotos(FRIGATE, NOW)).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});
