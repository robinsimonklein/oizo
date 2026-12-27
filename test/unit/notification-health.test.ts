import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraTable, siteTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { checkHealth, resetHealth } from '../../server/utils/notification-health';
import { getSettings, saveSettings } from '../../server/utils/settings';
import { emptyDatabase } from '../helpers';

const FRIGATE = 'http://frigate.test:5000';
const START = new Date('2026-12-09T14:00:00Z');
const at = (minutes: number) => new Date(START.getTime() + minutes * 60 * 1000);

// Frigate as the tests describe it: reachable or not, its enabled cameras and the frames each one receives.
let frigate: {
  up: boolean;
  enabled: string[];
  fps: Record<string, number>;
  statsOk: boolean;
  stats: Record<string, object>;
};

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

const stubFrigate = () =>
  vi.stubGlobal('fetch', async (input: URL | string) => {
    if (!frigate.up) throw new TypeError('fetch failed');
    const path = new URL(input).pathname;
    if (path === '/api/config') {
      const cameras = Object.fromEntries(
        [...new Set([...frigate.enabled, 'off'])].map(name => [name, { enabled: name !== 'off' }]),
      );
      return json({ cameras });
    }
    if (path === '/api/version') return new Response('0.18.0');
    if (path === '/api/stats') {
      if (!frigate.statsOk) return new Response('error', { status: 500 });
      return json({
        cameras: Object.fromEntries(
          Object.entries(frigate.fps).map(([name, fps]) => [name, { camera_fps: fps, ...frigate.stats[name] }]),
        ),
        service: { version: '0.18.0' },
      });
    }
    return new Response('not found', { status: 404 });
  });

const camera = (frigateName: string, site: string) => {
  const siteId = useDrizzle()
    .insert(siteTable)
    .values({ name: site, type: 'feeder', createdAt: START })
    .returning()
    .get().id;
  useDrizzle().insert(cameraTable).values({ siteId, frigateName, createdAt: START }).run();
};

const titles = async (minutes: number) =>
  (await checkHealth(at(minutes))).map(draft => {
    const { title, body } = draft.render('en', 'UTC');
    return { key: draft.key, title, body: body.replaceAll('\u202f', ' ') };
  });

let previousUrl: string;

beforeEach(() => {
  emptyDatabase();
  resetHealth();
  previousUrl = getSettings().frigateUrl;
  saveSettings({ frigateUrl: FRIGATE });
  frigate = { up: true, enabled: ['jardin', 'balcon'], fps: { jardin: 5, balcon: 5 }, statsOk: true, stats: {} };
  stubFrigate();
  camera('jardin', 'Garden feeder');
  camera('balcon', 'Balcony');
});

afterEach(() => {
  vi.unstubAllGlobals();
  saveSettings({ frigateUrl: previousUrl });
});

describe('caméra silencieuse', () => {
  it('alerte une fois, après 10 minutes sans image', async () => {
    frigate.fps.jardin = 0;
    expect(await titles(0)).toEqual([]);
    expect(await titles(5)).toEqual([]);
    expect(await titles(10)).toEqual([
      {
        key: `health:camera:jardin:${START.toISOString()}`,
        title: 'Camera “jardin” is silent',
        body: 'Frigate has received no image from it since 2:00 PM: Garden feeder is not being watched.',
      },
    ]);
    // Same outage, same key: the queue will not send it again.
    expect((await titles(30)).map(draft => draft.key)).toEqual([`health:camera:jardin:${START.toISOString()}`]);
  });

  it('ne nomme pas le site quand il n’y en a qu’un', async () => {
    useDrizzle().delete(siteTable).where(eq(siteTable.name, 'Balcony')).run();
    frigate.fps.jardin = 0;
    await titles(0);
    expect((await titles(10)).map(draft => draft.body)).toEqual([
      'Frigate has received no image from it since 2:00 PM: nothing is being watched.',
    ]);
  });

  it('repart de zéro quand la caméra revient', async () => {
    frigate.fps.jardin = 0;
    await titles(0);
    frigate.fps.jardin = 5;
    expect(await titles(5)).toEqual([]);
    frigate.fps.jardin = 0;
    expect(await titles(10)).toEqual([]);
    expect((await titles(20)).map(draft => draft.key)).toEqual([`health:camera:jardin:${at(10).toISOString()}`]);
  });

  it('compte comme silencieuse une caméra absente des statistiques', async () => {
    delete frigate.fps.balcon;
    await titles(0);
    expect((await titles(10)).map(draft => draft.title)).toEqual(['Camera “balcon” is silent']);
  });

  it('ignore une caméra éteinte dans Frigate ou rattachée à aucun site', async () => {
    camera('off', 'Nest box');
    frigate.enabled = ['jardin', 'balcon', 'rue'];
    frigate.fps = { jardin: 5, balcon: 5, off: 0, rue: 0 };
    await titles(0);
    expect(await titles(10)).toEqual([]);
  });

  it('laisse l’alerte Frigate couvrir les caméras quand Frigate ne répond plus', async () => {
    frigate.fps.jardin = 0;
    await titles(0);
    frigate.up = false;
    await titles(5);
    expect((await titles(15)).map(draft => draft.title)).toEqual(['Frigate unreachable']);
  });

  it('garde l’état des caméras quand les statistiques sont illisibles', async () => {
    frigate.fps.jardin = 0;
    await titles(0);
    frigate.statsOk = false;
    await titles(5);
    expect((await titles(10)).map(draft => draft.title)).toEqual(['Camera “jardin” is silent']);
  });
});

describe('détection bloquée', () => {
  it('alerte quand les images arrivent sans être analysées', async () => {
    // The figures of a real Frigate whose detector was stuck.
    frigate.fps.jardin = 6.1;
    frigate.stats.jardin = { process_fps: 0.1, skipped_fps: 6, detection_enabled: true };
    expect(await titles(0)).toEqual([]);
    expect(await titles(10)).toEqual([
      {
        key: `health:stalled:jardin:${START.toISOString()}`,
        title: 'Detection stuck on “jardin”',
        body: 'Frigate receives its images but has stopped analyzing them since 2:00 PM: birds at Garden feeder are no longer detected. Restart Frigate.',
      },
    ]);
  });

  it('laisse passer un détecteur seulement chargé, et la détection coupée exprès', async () => {
    frigate.stats.jardin = { process_fps: 0.8, detection_enabled: true };
    frigate.stats.balcon = { process_fps: 0, detection_enabled: false };
    await titles(0);
    expect(await titles(10)).toEqual([]);
  });

  it('repart de zéro quand l’analyse reprend, ou quand la caméra devient silencieuse', async () => {
    frigate.stats.jardin = { process_fps: 0 };
    await titles(0);
    frigate.stats.jardin = { process_fps: 5 };
    expect(await titles(5)).toEqual([]);
    frigate.stats.jardin = { process_fps: 0 };
    expect(await titles(10)).toEqual([]);
    frigate.fps.jardin = 0;
    expect(await titles(20)).toEqual([]);
    expect((await titles(30)).map(draft => draft.title)).toEqual(['Camera “jardin” is silent']);
  });
});
