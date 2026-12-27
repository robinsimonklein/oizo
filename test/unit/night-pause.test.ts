import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { Aedes } from 'aedes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraTable, siteTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import {
  applyNightPause,
  nightPauseSettingsChanged,
  nightPauseState,
  stopNightPause,
} from '../../server/utils/night-pause';
import { checkHealth, resetHealth } from '../../server/utils/notification-health';
import { getSettings, saveSettings } from '../../server/utils/settings';
import { isNightPause, nightPauseAt } from '../../shared/utils/sun';
import { emptyDatabase } from '../helpers';

const PARIS = { latitude: 48.8566, longitude: 2.3522 };
// In Paris that day, the sun sets at about 16:59 and rises at about 8:43 (UTC+1).
const DAY = new Date('2026-12-27T14:00:00Z');
const NIGHT = new Date('2026-12-27T22:00:00Z');
const MORNING = new Date('2026-12-28T08:00:00Z');
const later = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);

let broker: Aedes;
let server: Server;
let sockets: Socket[];
let orders: string[];
/** What Frigate does: the detection it has, and whether it obeys the broker. */
let frigate: { up: boolean; detects: boolean; obeys: boolean };

/** A check of the task, and the time for its orders to go through the broker. */
const check = async (now: Date) => {
  await applyNightPause(now);
  await new Promise(resolve => setTimeout(resolve, 30));
};
const pausedAt = () => useDrizzle().select().from(cameraTable).get()!.detectionPausedAt;
const setSite = (values: Partial<typeof siteTable.$inferInsert>) => useDrizzle().update(siteTable).set(values).run();

beforeEach(async () => {
  emptyDatabase();
  resetHealth();
  orders = [];
  sockets = [];
  frigate = { up: true, detects: true, obeys: true };
  broker = await Aedes.createBroker();
  broker.on('publish', packet => {
    if (packet.topic !== 'frigate/jardin/detect/set') return;
    orders.push(packet.payload.toString());
    if (frigate.obeys) frigate.detects = packet.payload.toString() === 'ON';
  });
  server = createServer(socket => {
    sockets.push(socket);
    broker.handle(socket);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  saveSettings({
    mqttUrl: `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`,
    frigateUrl: 'http://frigate.test:5000',
    frigateReadOnly: false,
  });
  vi.stubGlobal('fetch', async (input: URL | string) => {
    if (!frigate.up) throw new TypeError('fetch failed');
    const path = new URL(input).pathname;
    if (path === '/api/config') return Response.json({ cameras: { jardin: { enabled: true } } });
    if (path === '/api/version') return new Response('0.18.4');
    return Response.json({
      cameras: { jardin: { camera_fps: 6, process_fps: 6, detection_enabled: frigate.detects } },
    });
  });
  const { id } = useDrizzle()
    .insert(siteTable)
    .values({ name: 'Garden', type: 'feeder', ...PARIS, nightPause: true, createdAt: DAY })
    .returning()
    .get();
  useDrizzle().insert(cameraTable).values({ siteId: id, frigateName: 'jardin', createdAt: DAY }).run();
});

afterEach(async () => {
  await stopNightPause();
  vi.unstubAllGlobals();
  saveSettings({ mqttUrl: '', frigateReadOnly: false });
  await new Promise<void>(resolve => broker.close(() => resolve()));
  server.close();
});

describe('hours of the pause', () => {
  it('goes from 45 minutes after sunset to 45 minutes before sunrise', () => {
    const { from, until } = nightPauseAt(DAY, PARIS.latitude, PARIS.longitude)!;
    expect(from.toISOString()).toMatch(/^2026-12-27T16:4/);
    expect(until.toISOString()).toMatch(/^2026-12-28T0(6:5|7:0)/);
    expect(isNightPause(from, PARIS.latitude, PARIS.longitude)).toBe(true);
    expect(isNightPause(until, PARIS.latitude, PARIS.longitude)).toBe(false);
  });

  it('follows the sun of the site, not the clock of the server', () => {
    // Noon and midnight in Auckland, while the tests run on Paris time.
    expect(isNightPause(new Date('2026-12-26T23:00:00Z'), -36.85, 174.76)).toBe(false);
    expect(isNightPause(new Date('2026-12-27T11:00:00Z'), -36.85, 174.76)).toBe(true);
  });

  it('pauses nothing in a polar night or day', () => {
    expect(nightPauseAt(DAY, 78.22, 15.65)).toBeNull();
    expect(nightPauseAt(new Date('2026-06-21T23:00:00Z'), 78.22, 15.65)).toBeNull();
  });
});

describe('night pause', () => {
  it('turns the detection off at night, and back on in the morning', async () => {
    await check(DAY);
    expect(orders).toEqual([]);

    await check(NIGHT);
    expect(orders).toEqual(['OFF']);
    expect(pausedAt()).toEqual(NIGHT);
    await check(later(NIGHT, 1));
    expect(orders).toEqual(['OFF']);

    await check(MORNING);
    expect(frigate.detects).toBe(true);
    await check(later(MORNING, 1));
    expect(pausedAt()).toBeNull();
    // Closed properly: no last will.
    expect(orders).toEqual(['OFF', 'ON']);
  });

  it('asks again until Frigate has turned the detection on', async () => {
    await check(NIGHT);
    frigate.obeys = false;
    await check(MORNING);
    await check(later(MORNING, 1));
    expect(pausedAt()).not.toBeNull();
    frigate.obeys = true;
    await check(later(MORNING, 2));
    expect(frigate.detects).toBe(true);
    await check(later(MORNING, 3));
    expect(pausedAt()).toBeNull();
  });

  it('ends the pause even when Frigate does not give its statistics', async () => {
    await check(NIGHT);
    frigate.up = false;
    await check(MORNING);
    expect(frigate.detects).toBe(true);
  });

  it('does not trust statistics read right after the order', async () => {
    await check(NIGHT);
    setSite({ nightPause: false });
    await check(later(NIGHT, 0.1));
    await check(later(NIGHT, 0.2));
    expect(pausedAt()).not.toBeNull();
    await check(later(NIGHT, 1.2));
    expect(pausedAt()).toBeNull();
    expect(frigate.detects).toBe(true);
  });

  it('has the broker turn the detection on when the application disappears', async () => {
    await check(NIGHT);
    expect(frigate.detects).toBe(false);
    sockets.forEach(socket => socket.destroy());
    await vi.waitFor(() => expect(frigate.detects).toBe(true));
  });

  it('turns the detection on when the application stops, and pauses again when it is back', async () => {
    await check(NIGHT);
    await stopNightPause();
    expect(frigate.detects).toBe(true);
    await check(later(NIGHT, 5));
    expect(frigate.detects).toBe(false);
  });

  it('leaves alone a detection turned off by someone else', async () => {
    frigate.detects = false;
    await check(NIGHT);
    await check(MORNING);
    expect(orders).toEqual([]);
  });

  it('does nothing without the option, without a position, or in read-only mode', async () => {
    setSite({ nightPause: false });
    await check(NIGHT);
    setSite({ nightPause: true, latitude: null, longitude: null });
    await check(NIGHT);
    setSite(PARIS);
    saveSettings({ frigateReadOnly: true });
    await check(NIGHT);
    expect(orders).toEqual([]);
  });

  it('ends the pause when the read-only mode is turned on', async () => {
    await check(NIGHT);
    const previous = { ...getSettings() };
    saveSettings({ frigateReadOnly: true });
    await nightPauseSettingsChanged(getSettings(), previous);
    expect(frigate.detects).toBe(true);
    expect(pausedAt()).toBeNull();
  });

  it('says when Frigate does not follow', async () => {
    frigate.obeys = false;
    const state = () => nightPauseState(useDrizzle().select().from(cameraTable).get()!);
    await check(NIGHT);
    expect(state()).toBe('paused');
    await check(later(NIGHT, 1));
    await check(later(NIGHT, 2));
    expect(state()).toBe('refused');
  });
});

describe('alert', () => {
  const titles = async (at: Date) => (await checkHealth(at)).map(draft => draft.render('en', 'UTC').title);

  it('only tells of a pause that does not end', async () => {
    await check(NIGHT);
    expect(await titles(NIGHT)).toEqual([]);
    expect(await titles(later(NIGHT, 30))).toEqual([]);

    frigate.obeys = false;
    await check(MORNING);
    expect(await titles(MORNING)).toEqual([]);
    expect(await titles(later(MORNING, 10))).toEqual(['Detection still paused on “jardin”']);

    frigate.obeys = true;
    await check(later(MORNING, 11));
    await check(later(MORNING, 12));
    expect(await titles(later(MORNING, 12))).toEqual([]);
  });
});
