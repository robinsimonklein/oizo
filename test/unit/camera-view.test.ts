import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isObstructed, probableCause, studentTail } from '../../shared/utils/camera-view';
import { cameraTable, cameraViewTable, siteTable, weatherTable } from '../../server/database/schema';
import { forgetCameras, recordCameras } from '../../server/utils/camera-state';
import {
  measureView,
  obstructionOf,
  recordView,
  relearnView,
  resetCameraViews,
  watchCameraViews,
} from '../../server/utils/camera-view';
import { useDrizzle } from '../../server/utils/drizzle';
import { checkHealth, isUrgent, resetHealth } from '../../server/utils/notification-health';
import { getSettings, saveSettings } from '../../server/utils/settings';
import { emptyDatabase } from '../helpers';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = new Date('2026-12-01T10:00:00Z');
const day = (days: number, minutes = 0) => new Date(START.getTime() + days * DAY + minutes * MINUTE);

// The lowest detail that lasted on five clear days of a real feeder camera, then with raindrops and condensation.
const CLEAR = [3.08, 3.12, 3.11, 3.05, 3.04];
const RAINDROPS = 2.63;
const CONDENSATION = 2.25;

let cameraId: number;
let siteId: number;
let previousUrl: string;

beforeEach(() => {
  emptyDatabase();
  resetCameraViews();
  resetHealth();
  previousUrl = getSettings().frigateUrl;
  const db = useDrizzle();
  siteId = db
    .insert(siteTable)
    .values({ name: 'Garden', type: 'feeder', latitude: 48, longitude: 7, createdAt: START })
    .returning()
    .get().id;
  cameraId = db.insert(cameraTable).values({ siteId, frigateName: 'jardin', createdAt: START }).returning().get().id;
});
afterEach(() => {
  saveSettings({ frigateUrl: previousUrl });
  forgetCameras();
  vi.unstubAllGlobals();
});

const camera = () => useDrizzle().select().from(cameraTable).where(eq(cameraTable.id, cameraId)).get()!;
const days = () => useDrizzle().select().from(cameraViewTable).all();
/** Half an hour of readings, one every 5 minutes. */
const halfHour = (from: Date, detail: number) => {
  for (let index = 0; index < 6; index++)
    recordView(cameraId, 7, detail, new Date(from.getTime() + index * 5 * MINUTE));
};
const learn = () => CLEAR.forEach((detail, index) => halfHour(day(index), detail));

describe('loi de Student', () => {
  it('retrouve les valeurs des tables, pour un nombre pair ou impair de degrés', () => {
    for (const [t, freedom, chance] of [
      [63.657, 1, 0.005],
      [6.965, 2, 0.01],
      [4.541, 3, 0.01],
      [3.747, 4, 0.01],
      [2.015, 5, 0.05],
      [2.756, 29, 0.005],
    ] as const)
      expect(studentTail(t, freedom)).toBeCloseTo(chance, 4);
    expect(studentTail(0, 3)).toBeCloseTo(0.5, 10);
  });
});

describe('vue gênée', () => {
  it('reconnaît les gouttes et la buée d’une vraie caméra, pas un jour de plus', () => {
    expect(isObstructed(RAINDROPS, CLEAR)).toBe(true);
    expect(isObstructed(CONDENSATION, CLEAR)).toBe(true);
    expect(isObstructed(3.0, CLEAR)).toBe(false);
    expect(isObstructed(3.6, CLEAR)).toBe(false);
  });

  it('demande une chute plus forte quand les jours connus sont peu nombreux ou différents', () => {
    expect(isObstructed(CONDENSATION, [])).toBe(false);
    expect(isObstructed(CONDENSATION, [3.08])).toBe(false);
    expect(isObstructed(CONDENSATION, [3.08, 3.12])).toBe(false);
    expect(isObstructed(CONDENSATION, [2.3, 3.6, 2.9, 3.4, 2.6])).toBe(false);
  });

  it('ne dit rien d’une image qui ne change jamais', () => {
    expect(isObstructed(1, [3, 3, 3, 3])).toBe(false);
  });
});

describe('détail d’une image', () => {
  // Random grey levels: as much detail everywhere.
  const textured = () => {
    const pixels = Buffer.alloc(640 * 360);
    let seed = 1;
    for (let index = 0; index < pixels.length; index++) {
      seed = (seed * 16807) % 2147483647;
      pixels[index] = seed % 256;
    }
    return sharp(pixels, { raw: { width: 640, height: 360, channels: 1 } });
  };

  it('baisse quand toute la vue est floue, et quand un côté seulement l’est', async () => {
    const clear = await textured().png().toBuffer();
    const blurred = await sharp(clear).blur(6).png().toBuffer();
    const half = await sharp(blurred).extract({ left: 0, top: 0, width: 320, height: 360 }).png().toBuffer();
    const partly = await sharp(clear)
      .composite([{ input: half, left: 0, top: 0 }])
      .png()
      .toBuffer();
    const [a, b, c] = await Promise.all([clear, partly, blurred].map(measureView));
    expect(a).toBeGreaterThan(b!);
    expect(b).toBeGreaterThan(c!);
    expect(b).toBeCloseTo((a! + c!) / 2, 0);
  });
});

describe('suivi d’une caméra', () => {
  it('apprend les jours nets, puis signale une vue qui reste gênée', () => {
    learn();
    expect(days().map(row => row.detail)).toEqual(CLEAR);
    expect(camera().obstructedAt).toBeNull();

    halfHour(day(5), CONDENSATION);
    expect(camera().obstructedAt).toEqual(day(5));
    // That day does not count as a clear one.
    expect(days().at(-1)!.detail).toBeNull();
  });

  it('laisse passer ce qui ne dure pas', () => {
    learn();
    halfHour(day(5), 3.1);
    for (let index = 6; index < 11; index++) recordView(cameraId, 7, 1, day(5, index * 5));
    expect(camera().obstructedAt).toBeNull();
    recordView(cameraId, 7, 1, day(5, 55));
    expect(camera().obstructedAt).not.toBeNull();
  });

  it('se remet dès que la vue redevient nette, sans compter cette journée', () => {
    learn();
    halfHour(day(5), CONDENSATION);
    recordView(cameraId, 7, 3.1, day(5, 30));
    expect(camera().obstructedAt).toBeNull();
    expect(days().at(-1)!.detail).toBeNull();
  });

  it('garde le début d’une gêne qui dure plusieurs jours', () => {
    learn();
    halfHour(day(5), CONDENSATION);
    halfHour(day(6), CONDENSATION);
    expect(camera().obstructedAt).toEqual(day(5));
  });

  it('oublie les jours trop anciens', () => {
    learn();
    halfHour(day(33), 3.1);
    // Days 0 to 2 are more than 30 days old.
    expect(days()).toHaveLength(3);
  });

  it('réapprend tout à la demande', () => {
    learn();
    halfHour(day(5), CONDENSATION);
    relearnView(cameraId);
    expect(camera().obstructedAt).toBeNull();
    expect(days()).toEqual([]);
    halfHour(day(5, 30), CONDENSATION);
    expect(camera().obstructedAt).toBeNull();
  });
});

describe('lecture des caméras', () => {
  let asked: string[];
  beforeEach(async () => {
    saveSettings({ frigateUrl: 'http://frigate.test:5000' });
    recordCameras([{ name: 'jardin', fps: 5 }]);
    asked = [];
    const image = await sharp({ create: { width: 640, height: 360, channels: 3, background: 'green' } })
      .jpeg()
      .toBuffer();
    vi.stubGlobal('fetch', async (url: URL) => {
      asked.push(url.pathname);
      return new Response(new Uint8Array(image));
    });
  });

  it('lit l’image de chaque caméra, de jour seulement', async () => {
    expect(await watchCameraViews(new Date('2026-12-08T11:00:00Z'))).toBe(1);
    expect(asked).toEqual(['/api/jardin/latest.jpg']);
    expect(await watchCameraViews(new Date('2026-12-08T22:00:00Z'))).toBe(0);
  });

  it('laisse de côté une caméra muette, ou dont le site n’a pas de position', async () => {
    recordCameras([{ name: 'jardin', fps: 0 }]);
    expect(await watchCameraViews(new Date('2026-12-08T11:00:00Z'))).toBe(0);
    recordCameras([{ name: 'jardin', fps: 5 }]);
    useDrizzle().update(siteTable).set({ latitude: null, longitude: null }).run();
    expect(await watchCameraViews(new Date('2026-12-08T11:00:00Z'))).toBe(0);
    expect(asked).toEqual([]);
  });

  it('ne laisse pas une gêne affichée quand le site perd sa position', async () => {
    learn();
    halfHour(day(5), CONDENSATION);
    useDrizzle().update(siteTable).set({ latitude: null, longitude: null }).run();
    await watchCameraViews(day(5, 30));
    expect(camera().obstructedAt).toBeNull();
  });
});

describe('cause probable', () => {
  const hour = (temperature: number | null, humidity: number | null, rest = {}) => ({
    temperature,
    humidity,
    precipitation: 0,
    snowfall: 0,
    weatherCode: 3,
    ...rest,
  });

  it('suit la météo des heures d’avant', () => {
    expect(probableCause([])).toBeNull();
    expect(probableCause([hour(-1, 90, { snowfall: 0.5 }), hour(-2, 80), hour(-2, 80), hour(-2, 80)])).toBe('snow');
    expect(probableCause([hour(6, 90, { precipitation: 1 }), hour(6, 80)])).toBe('rain');
    expect(probableCause([hour(6, 80), hour(6, 80, { weatherCode: 45 })])).toBe('fog');
    // Milder, damp air on glass still cold.
    expect(probableCause([hour(1, 95), hour(3, 97)])).toBe('condensation');
    expect(probableCause([hour(-4, 95), hour(-2, 97)])).toBe('frost');
    expect(probableCause([hour(12, 50), hour(14, 45)])).toBeNull();
    expect(probableCause([hour(null, null)])).toBeNull();
  });

  it('la cherche dans la météo du site', () => {
    const time = new Date('2026-12-08T09:00:00Z');
    useDrizzle()
      .insert(weatherTable)
      .values({ siteId, time, temperature: 6, humidity: 90, precipitation: 1.2, snowfall: 0 })
      .run();
    const obstructedAt = new Date('2026-12-08T10:10:00Z');
    expect(obstructionOf({ siteId, obstructedAt })).toEqual({ since: obstructedAt.toISOString(), cause: 'rain' });
    expect(obstructionOf({ siteId, obstructedAt: null })).toBeNull();
  });
});

describe('notification', () => {
  it('prévient les administrateurs une fois par jour au plus, hors heures calmes', async () => {
    saveSettings({ frigateUrl: 'http://frigate.test:5000' });
    vi.stubGlobal('fetch', async () => new Response('error', { status: 500 }));
    learn();
    halfHour(day(5), CONDENSATION);
    const [draft, ...others] = (await checkHealth(day(5, 30))).filter(item => item.key.includes('obstructed'));
    expect(others).toEqual([]);
    expect(draft!.key).toBe('health:obstructed:jardin:2026-12-06');
    expect(isUrgent(draft!)).toBe(false);
    expect(isUrgent({ type: 'health', key: 'health:mqtt:x' })).toBe(true);
    const text = draft!.render('en', 'UTC');
    expect(text.title).toBe('Camera “jardin” cannot see well');
    expect(text.body.replaceAll('\u202f', ' ')).toBe('Its view of Garden has been blurred or hidden since 10:00 AM.');
  });
});
