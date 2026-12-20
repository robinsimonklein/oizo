import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraTable, reserveTable, reserveViewTable, siteTable } from '../../server/database/schema';
import { forgetCameras, recordCameras } from '../../server/utils/camera-state';
import { useDrizzle } from '../../server/utils/drizzle';
import {
  listReserves,
  refillReserve,
  removeReserve,
  reserveDrafts,
  resetReserveReadings,
  setReserveZone,
  watchReserves,
} from '../../server/utils/reserve';
import { saveSettings } from '../../server/utils/settings';
import { reserveStateOf, reserveView, reserveZoneSchema } from '../../shared/utils/reserve';
import { emptyDatabase } from '../helpers';

const HOUR = 3600 * 1000;
const WIDTH = 320;
const HEIGHT = 180;
const ZONE = { x: 0.5, y: 0.25, width: 0.25, height: 0.5 };
const corner = (x: number, y: number) => ({ x, y });
const CORNERS = [corner(0.5, 0.25), corner(0.75, 0.25), corner(0.75, 0.75), corner(0.5, 0.75)];
// On the equator at 0° of longitude: the sun rises around 6 am UTC and sets around 6 pm, all year.
const day = (index: number, hour: number) => new Date(Date.UTC(2026, 2, 20 + index, hour));

/** What the camera sees: how much of the reserve is gone from the top, and what is in the way. */
let scene: { gone: number; fog?: boolean; bird?: boolean; light?: number };

// Reproducible noise.
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A garden (some texture), and a reserve: seeds (a lot of texture) over a plain brown back. */
const image = async () => {
  const { gone, fog = false, bird = false, light = 1 } = scene;
  const data = Buffer.alloc(WIDTH * HEIGHT * 3);
  const top = ZONE.y * HEIGHT;
  const seedsFrom = top + ZONE.height * HEIGHT * gone;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const inZone =
        x >= ZONE.x * WIDTH && x < (ZONE.x + ZONE.width) * WIDTH && y >= top && y < top + ZONE.height * HEIGHT;
      let [color, texture] = inZone && y >= seedsFrom ? [[130, 120, 100], 90] : [[90, 110, 70], 30];
      if (inZone && y < seedsFrom) [color, texture] = [[90, 60, 40], 2];
      if (bird && inZone) [color, texture] = [[40, 40, 40], 1];
      if (fog) texture = 1;
      const noise = (random() - 0.5) * texture * light;
      for (let c = 0; c < 3; c++) data[(y * WIDTH + x) * 3 + c] = Math.max(0, Math.min(255, color[c]! * light + noise));
    }
  }
  return sharp(data, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
    .png()
    .toBuffer();
};

let cameraId: number;
const reserve = () => listReserves().get(cameraId)!;

/** Watches one hour, with a reading every 10 minutes; the first reading of the next hour closes it. */
const watchHour = async (at: Date, readings = 4) => {
  for (let index = 0; index < readings; index++) await watchReserves(new Date(at.getTime() + (index * HOUR) / 6));
};
/** The light moves a little from one hour to the next, as it does outside. */
const lightAt = (hour: number) => 0.9 + 0.02 * ((hour * 7) % 5);
const watchHours = async (index: number, from: number, to: number) => {
  for (let hour = from; hour <= to; hour++) {
    scene.light = lightAt(hour);
    await watchHour(day(index, hour));
  }
  // Closes the last hour, in the evening.
  await watchReserves(day(index, 20));
};

beforeEach(() => {
  emptyDatabase();
  resetReserveReadings();
  saveSettings({ frigateUrl: 'http://frigate.test:5000' });
  seed = 1;
  scene = { gone: 0 };
  const db = useDrizzle();
  const siteId = db
    .insert(siteTable)
    .values({ name: 'Garden', type: 'feeder', latitude: 0, longitude: 0, createdAt: day(0, 0) })
    .returning()
    .get().id;
  cameraId = db
    .insert(cameraTable)
    .values({ siteId, frigateName: 'garden', createdAt: day(0, 0) })
    .returning()
    .get().id;
  recordCameras([{ name: 'garden', fps: 5 }] as Parameters<typeof recordCameras>[0]);
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(await image())));
  setReserveZone(cameraId, CORNERS, day(0, 7));
});

afterEach(() => {
  vi.unstubAllGlobals();
  forgetCameras();
});

describe('seed reserve', () => {
  it('learns what the full reserve looks like, then finds it full', async () => {
    expect(reserve()).toMatchObject({ state: 'learning', level: null, zone: CORNERS });
    await watchHours(0, 7, 16);
    await watchHours(1, 8, 10);
    expect(reserve()).toMatchObject({ state: 'ok', level: 1 });
    expect(reserveDrafts()).toEqual([]);
  });

  it('follows the level down, and says once that it runs low, then that it is empty', async () => {
    await watchHours(0, 7, 16);
    scene.gone = 0.75;
    await watchHours(1, 8, 10);
    expect(reserve()).toMatchObject({ state: 'low', level: 0.25 });
    const [low] = reserveDrafts();
    expect(low).toMatchObject({ type: 'seeds', url: '/' });
    expect(low!.render('en')).toEqual({
      title: 'Time to refill the seeds',
      body: 'At this pace, the reserve will be empty within a day.',
    });
    expect(reserveDrafts()[0]!.key).toBe(low!.key);

    scene.gone = 1;
    await watchHours(1, 12, 14);
    expect(reserve()).toMatchObject({ state: 'empty', level: 0 });
    const [empty] = reserveDrafts();
    expect(empty!.key).not.toBe(low!.key);
    expect(empty!.render('fr').title).toBe('Plus de graines');
  });

  it('ignores condensation, a bird that passes and an hour alone', async () => {
    await watchHours(0, 7, 16);
    await watchHours(1, 8, 9);

    scene.fog = true;
    await watchHours(1, 10, 13);
    expect(reserve()).toMatchObject({ level: 1 });

    scene.fog = false;
    scene.light = lightAt(14);
    for (let index = 0; index < 5; index++) {
      scene.bird = index < 2;
      await watchReserves(new Date(day(1, 14).getTime() + (index * HOUR) / 6));
    }
    scene.bird = false;
    await watchHours(1, 15, 15);
    expect(reserve()).toMatchObject({ level: 1 });

    scene.gone = 1;
    await watchHour(day(2, 8));
    scene.gone = 0;
    await watchHours(2, 9, 10);
    expect(reserve()).toMatchObject({ state: 'ok', level: 1 });
  });

  it('keeps an unclear hour of the first day out of the reference', async () => {
    scene.fog = true;
    await watchHour(day(0, 7));
    scene.fog = false;
    await watchHours(0, 8, 16);
    scene.gone = 1;
    await watchHours(1, 8, 10);
    expect(reserve()).toMatchObject({ state: 'empty' });
  });

  it('sees by itself that the reserve was filled', async () => {
    await watchHours(0, 7, 16);
    scene.gone = 1;
    await watchHours(1, 8, 10);
    const { filledAt } = reserve();
    scene.gone = 0;
    await watchHours(1, 12, 14);
    expect(reserve()).toMatchObject({ state: 'ok', level: 1 });
    expect(reserve().filledAt > filledAt).toBe(true);
    expect(reserveDrafts()).toEqual([]);
  });

  it('starts over when someone says they filled it', async () => {
    await watchHours(0, 7, 16);
    scene.gone = 1;
    await watchHours(1, 8, 10);
    expect(refillReserve(cameraId, day(1, 11))).toBe(true);
    expect(reserve()).toMatchObject({ state: 'learning', level: null, filledAt: day(1, 11).toISOString() });
    expect(useDrizzle().select().from(reserveViewTable).all()).toEqual([]);
  });

  it('says so when the zone holds nothing that could be told from an empty reserve', async () => {
    scene.gone = 1;
    await watchHours(0, 7, 16);
    await watchHours(1, 8, 10);
    expect(reserve()).toMatchObject({ state: 'unreadable', level: null });
    expect(reserveDrafts()).toEqual([]);
  });

  it('is not read while the view of its camera is obstructed', async () => {
    setReserveZone(cameraId, CORNERS, day(0, 5));
    const obstructed = (obstructedAt: Date | null) => useDrizzle().update(cameraTable).set({ obstructedAt }).run();
    obstructed(day(0, 11));
    expect(await watchReserves(day(0, 12))).toBe(0);
    obstructed(null);
    expect(await watchReserves(day(0, 12))).toBe(1);
  });

  it('reads nothing at night, from a silent camera or without a position', async () => {
    expect(await watchReserves(day(0, 0))).toBe(0);
    expect(await watchReserves(day(0, 12))).toBe(1);
    recordCameras([{ name: 'garden', fps: 0 }] as Parameters<typeof recordCameras>[0]);
    expect(await watchReserves(day(0, 12))).toBe(0);
    recordCameras([{ name: 'garden', fps: 5 }] as Parameters<typeof recordCameras>[0]);
    useDrizzle().update(siteTable).set({ latitude: null, longitude: null }).run();
    expect(await watchReserves(day(0, 12))).toBe(0);
  });

  it('stops watching', () => {
    removeReserve(cameraId);
    expect(useDrizzle().select().from(reserveTable).all()).toEqual([]);
    expect(refillReserve(cameraId)).toBe(false);
  });
});

describe('what a level means', () => {
  it('is low when what is left lasts less than a day at the pace so far', () => {
    const filled = day(0, 8);
    // Half gone in a day: the other half goes tomorrow. Half gone in four days: four more to come.
    expect(reserveStateOf(0.5, filled, day(1, 8))).toBe('low');
    expect(reserveStateOf(0.5, filled, day(4, 8))).toBe('ok');
    expect(reserveStateOf(0.2, filled, day(4, 8))).toBe('low');
    // No pace is known before a whole day, but nothing left is nothing left.
    expect(reserveStateOf(0.2, filled, day(0, 14))).toBe('ok');
    expect(reserveStateOf(0, filled, day(0, 14))).toBe('empty');
  });

  it('takes four corners of any shape, in any order', () => {
    const slanted = [corner(0.6, 0.8), corner(0.5, 0.3), corner(0.75, 0.2), corner(0.7, 0.7)];
    const { data } = reserveZoneSchema.safeParse(slanted);
    expect(data).toEqual([slanted[1], slanted[2], slanted[3], slanted[0]]);
  });

  it('refuses corners outside the image, too close, or that make a hollow', () => {
    const refused = (corners: { x: number; y: number }[]) => !reserveZoneSchema.safeParse(corners).success;
    expect(refused(CORNERS)).toBe(false);
    expect(refused(CORNERS.slice(1))).toBe(true);
    expect(refused([...CORNERS.slice(0, 3), corner(-0.1, 0.75)])).toBe(true);
    expect(refused([corner(0.5, 0.5), corner(0.51, 0.5), corner(0.51, 0.9), corner(0.5, 0.9)])).toBe(true);
    expect(refused([corner(0.2, 0.2), corner(0.8, 0.2), corner(0.45, 0.45), corner(0.2, 0.8)])).toBe(true);
  });

  it('only measures what is inside the corners', () => {
    // Plain inside the slanted zone, noisy right outside of it: its bounding box would read the noise.
    const [width, height] = [320, 180];
    const zone = [corner(0.4, 0.2), corner(0.8, 0.2), corner(0.6, 0.8), corner(0.2, 0.8)];
    const data = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
      const left = (0.4 - ((y / height - 0.2) / 0.6) * 0.2) * width;
      for (let x = 0; x < width; x++) {
        const inside = y >= 0.2 * height - 2 && y <= 0.8 * height + 2 && x >= left - 3 && x <= left + 0.4 * width + 3;
        data.fill(inside ? 100 : random() * 255, (y * width + x) * 3, (y * width + x) * 3 + 3);
      }
    }
    const view = reserveView({ data, width, height, channels: 3 }, zone);
    expect(view.cells.map(cell => cell[0])).toEqual(Array(16).fill(0));
    expect(view.around).toBeGreaterThan(3);
  });
});
