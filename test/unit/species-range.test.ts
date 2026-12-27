import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ranges from '../../server/database/ranges.json';
import species from '../../server/database/species.json';
import { cacheDir } from '../../server/utils/dirs';
import { hasRange, speciesRange } from '../../server/utils/species-range';
import { drawRange, onWorldMap, WORLD_HEIGHT, WORLD_WIDTH } from '../../server/utils/world-map';

const box = (west: number, south: number, east: number, north: number) => [
  [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ],
];
const answer = (coordinates: unknown) =>
  vi.fn(async () => Response.json({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  rmSync(join(cacheDir(), 'species-ranges'), { recursive: true, force: true });
});

describe('world map', () => {
  it('places the middle and the edges of the world', () => {
    const [x, y] = onWorldMap([0, 0]);
    expect(x).toBeCloseTo(WORLD_WIDTH / 2);
    expect(Math.abs(y - WORLD_HEIGHT / 2)).toBeLessThan(1);
    expect(Math.round(onWorldMap([-180, 0])[0])).toBe(0);
    expect(Math.round(onWorldMap([0, 90])[1])).toBe(0);
  });

  it('frames the range, at a continent at least, and leaves out a speck far away', () => {
    const europe = box(-5, 40, 30, 60);
    const { path, view } = drawRange([europe, box(18, -34, 18.6, -33.4), box(-8, 52, -7, 53)]);
    // Europe and the islet next to it, not the one in South Africa.
    expect(path.match(/M/g)).toHaveLength(2);
    const [x, y, width, height] = view;
    expect(width).toBeGreaterThanOrEqual(900);
    expect(width / height).toBeCloseTo(16 / 9, 1);
    const [parisX, parisY] = onWorldMap([2, 48]);
    expect(parisX > x && parisX < x + width && parisY > y && parisY < y + height).toBe(true);
  });

  it('shows the whole world, and no more, for a species living all over it', () => {
    const everywhere = [box(-179, -50, 179, 70), box(-179, -5, 179, 5)];
    expect(drawRange(everywhere).view.slice(0, 3)).toEqual([0, expect.any(Number), WORLD_WIDTH]);
  });
});

describe('species ranges', () => {
  it('lists only species of the catalog, the birds of a feeder among them', () => {
    const names = new Set(species.map(item => item.scientific));
    for (const name of Object.keys(ranges)) expect(names.has(name), name).toBe(true);
    for (const name of ['Parus major', 'Cyanistes caeruleus', 'Erithacus rubecula', 'Troglodytes troglodytes']) {
      expect(hasRange(name), name).toBe(true);
    }
    expect(hasRange('Avis inventa')).toBe(false);
    expect(hasRange(null)).toBe(false);
  });

  it('downloads a range once', async () => {
    const fetch = answer([box(-5, 40, 30, 60)]);
    vi.stubGlobal('fetch', fetch);
    const [range] = await Promise.all([speciesRange('Parus major'), speciesRange('Parus major')]);
    expect(range).toMatchObject({
      path: expect.stringMatching(/^M\d+ \d+l/),
      source: `https://www.inaturalist.org/taxa/${ranges['Parus major']}`,
    });
    expect(await speciesRange('Parus major')).toEqual(range);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('does not insist when it cannot be had, then tries again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetch = vi.fn(async () => new Response('busy', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    expect(await speciesRange('Erithacus rubecula')).toBeNull();
    expect(await speciesRange('Erithacus rubecula')).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(61_000);
    vi.stubGlobal('fetch', answer('not a range'));
    expect(await speciesRange('Erithacus rubecula')).toBeNull();

    vi.advanceTimersByTime(61_000);
    vi.stubGlobal('fetch', answer([box(-5, 40, 30, 60)]));
    expect(await speciesRange('Erithacus rubecula')).not.toBeNull();
  });
});
