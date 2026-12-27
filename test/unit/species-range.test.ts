import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import rangeSeasons from '../../server/database/range-seasons.json';
import ranges from '../../server/database/ranges.json';
import species from '../../server/database/species.json';
import { cacheDir } from '../../server/utils/dirs';
import { hasRange, speciesRange } from '../../server/utils/species-range';
import { drawRange, drawSeasons, onWorldMap, WORLD_HEIGHT, WORLD_WIDTH } from '../../server/utils/world-map';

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

  it('draws a far and small part of the range without framing the map on it', () => {
    const { path, view } = drawRange([box(-5, 40, 60, 65), box(170, -44, 175, -40)]);
    expect(path.match(/M/g)).toHaveLength(2);
    expect(view[0] + view[2]).toBeLessThan(onWorldMap([167, -46])[0]);
  });

  it('shows the whole world, and no more, for a species living all over it', () => {
    const everywhere = [box(-179, -50, 179, 70), box(-179, -5, 179, 5)];
    expect(drawRange(everywhere).view.slice(0, 3)).toEqual([0, expect.any(Number), WORLD_WIDTH]);
  });
});

// A line of `range-seasons.json`: 64 rows of 128 cells, summer north of a band of winter in the west.
const line = '1280.' + '10.ss116.'.repeat(4) + '10.ww116.'.repeat(4) + `${46 * 128}.`;

describe('seasons', () => {
  it('draws each season where it is, one next to the other', () => {
    const [summer, winter, ...others] = drawSeasons(line);
    expect(others).toEqual([]);
    expect([summer!.season, winter!.season]).toEqual(['summer', 'winter']);
    const top = (path: string) => Number(/^M\d+ (\d+)/.exec(path)![1]);
    expect(top(summer!.path)).toBeLessThan(top(winter!.path));
    expect(summer!.path.match(/M/g)).toHaveLength(1);
    expect(drawSeasons('8192.')).toEqual([]);
  });

  it('has a whole grid for each species, all with a range', () => {
    for (const [name, runs] of Object.entries(rangeSeasons)) {
      expect(ranges, name).toHaveProperty([name]);
      expect(runs, name).toMatch(/^(\d*[.yswp?])+$/);
      const cells = [...runs.matchAll(/(\d*)[.yswp?]/g)].reduce((sum, [, length]) => sum + Number(length || 1), 0);
      expect(cells, name).toBe(64 * 128);
    }
  });

  it('knows the migrants of a European garden', () => {
    const letters = (name: keyof typeof rangeSeasons) => new Set(rangeSeasons[name].replace(/[\d.?]/g, ''));
    expect(letters('Hirundo rustica')).toContain('s');
    expect(letters('Hirundo rustica')).toContain('w');
    expect(letters('Fringilla montifringilla')).toContain('w');
    // It stays: no seasons to show.
    expect(rangeSeasons).not.toHaveProperty('Parus major');
  });
});

describe('species ranges', () => {
  it('lists only species of the catalog, the birds of a feeder among them', () => {
    const names = new Set(species.map(item => item.scientific));
    for (const [name, range] of Object.entries(ranges)) {
      expect(names.has(name), name).toBe(true);
      expect(range, name).toMatch(/^2\.\d+\/\d+$/);
    }
    for (const name of [
      'Parus major',
      'Cyanistes caeruleus',
      'Erithacus rubecula',
      'Troglodytes troglodytes',
      'Sitta europaea',
    ]) {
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
      seasons: [],
      source: `https://www.inaturalist.org/taxa/${ranges['Parus major'].split('/')[1]}`,
    });
    expect(await speciesRange('Parus major')).toEqual(range);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('comes with the seasons of a migratory species', async () => {
    vi.stubGlobal('fetch', answer([box(-5, 40, 30, 60)]));
    const range = await speciesRange('Hirundo rustica');
    expect(range!.seasons.map(({ season }) => season)).toEqual(expect.arrayContaining(['summer', 'winter']));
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
