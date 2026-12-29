import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { useStorage } from 'nitro/storage';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cameraTable,
  detectionTable,
  shareTable,
  siteTable,
  speciesTable,
  userTable,
  visitTable,
} from '../../server/database/schema';
import { resetRecordingShifts } from '../../server/utils/bird-image';
import { sharePreviewImage } from '../../server/utils/detection-media';
import { translator } from '../../server/utils/i18n';
import { detectionImagePath } from '../../server/utils/media-store';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import {
  deleteShare,
  findActiveShare,
  findShareById,
  linkSite,
  linkVisit,
  listShares,
  prepareSharePreview,
  publicShare,
  recordShareView,
  shareDetection,
  shareVisit,
} from '../../server/utils/share';
import { seedSpecies } from '../../server/utils/species';
import { expiryDate, sitePreview, visitPreview } from '../../shared/utils/share';
import type { Box } from '../../shared/utils/visit';
import { at, detection, emptyDatabase, identifyAs, plain } from '../helpers';

const db = () => useDrizzle();
const speciesId = (englishName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;
const visitOf = (detectionId: string) =>
  db().select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get()!.visitId!;

// An identified detection, in its own visit.
const seen = (id: string, from: number, englishName: string | null, camera = 'mangeoire') => {
  ingestDetection(detection(id, from, from + 10, { camera }));
  if (!englishName) return;
  identifyAs(id, speciesId(englishName), 0.9);
};

const ADMIN = { id: 'admin', role: 'admin' };

// A visit's link as they were made when they had options.
let olds = 0;
const oldLink = (options: Partial<typeof shareTable.$inferInsert>) =>
  db()
    .insert(shareTable)
    .values({ token: `old-link-${olds++}`.padEnd(32, '_'), visitId: visitOf('a'), createdAt: new Date(), ...options })
    .returning()
    .get();

let siteId: number;

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
  seen('a', 0, 'Eurasian magpie');
  seen('b', 500, 'European robin');
  seen('c', 1000, null);
  // An unknown camera creates a second site.
  seen('d', 2000, 'Eurasian magpie', 'jardin');
  siteId = db().select().from(cameraTable).where(eq(cameraTable.frigateName, 'mangeoire')).get()!.siteId;
});

describe('lien vers une visite', () => {
  it('s’ouvre avec son jeton, ne montre que sa visite et ses images', async () => {
    const share = linkVisit(visitOf('a'), null)!;
    expect(share.token).toMatch(/^[\w-]{32}$/);
    const found = (await findActiveShare(share.token))!;

    const page = await publicShare(found, 'fr');
    expect(page).toMatchObject({
      kind: 'visit',
      visit: { species: [{ name: 'Pie bavarde', birds: 1 }], startedAt: at(0).toISOString() },
    });
    expect(JSON.stringify(page)).not.toMatch(/latitude|longitude/);

    expect(await shareDetection(found, 'a')).toBeDefined();
    expect(await shareDetection(found, 'b')).toBeUndefined();
    expect(await shareVisit(found, visitOf('b'))).toBeUndefined();
  });

  it('sans les heures, ne garde que le jour', async () => {
    const share = oldLink({ showTimes: false });
    const page = await publicShare(share, 'fr');
    if (page?.kind !== 'visit') throw new Error('visit expected');
    const day = at(0);
    expect(page.visit.startedAt).toBe(
      new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12)).toISOString(),
    );
    expect(page.visit.endedAt).toBeNull();
    expect(page.visit.sun).toBeNull();
    expect(page.visit.duration).toBe(10);
  });

  it('gives the timeline of the species named, moved to noon with the visit when times are hidden', async () => {
    // An unnamed bird in the same visit: none of it is shown.
    ingestDetection(detection('z', 4, 8));
    const shown = await publicShare(linkVisit(visitOf('a'), null)!, 'fr');
    if (shown?.kind !== 'visit') throw new Error('visit expected');
    expect(shown.visit.timeline).toMatchObject({
      startedAt: at(0).toISOString(),
      species: [{ name: 'Pie bavarde', score: null, toReview: false }],
      detections: [{ id: 'a', startedAt: at(0).toISOString(), endedAt: at(10).toISOString(), speciesScore: null }],
    });

    const hidden = await publicShare(oldLink({ showTimes: false }), 'fr');
    if (hidden?.kind !== 'visit') throw new Error('visit expected');
    const { timeline } = hidden.visit;
    expect(timeline.startedAt).toBe(hidden.visit.startedAt);
    expect(JSON.stringify(timeline)).not.toContain(at(0).toISOString().slice(0, 16));
    // How long the bird stayed is all that is left.
    expect(Date.parse(timeline.detections[0]!.endedAt!) - Date.parse(timeline.detections[0]!.startedAt)).toBe(10_000);
  });

  it('refuse un jeton inconnu, mal formé, expiré ou révoqué', async () => {
    expect(await findActiveShare('../../etc/passwd')).toBeUndefined();
    expect(await findActiveShare('x'.repeat(32))).toBeUndefined();

    const now = new Date();
    const expiring = linkSite({ siteId, expiry: 'day' }, null, now)!;
    expect(expiring.expiresAt).toEqual(expiryDate('day', now));
    expect(await findActiveShare(expiring.token, now)).toBeDefined();
    expect(await findActiveShare(expiring.token, new Date(now.getTime() + 2 * 86_400_000))).toBeUndefined();

    const revoked = linkVisit(visitOf('a'), null)!;
    deleteShare(revoked.id);
    expect(await findActiveShare(revoked.token)).toBeUndefined();
  });

  it('disparaît avec sa visite', async () => {
    const share = linkVisit(visitOf('a'), null)!;
    db().update(detectionTable).set({ visitId: null }).where(eq(detectionTable.id, 'a')).run();
    db().delete(visitTable).where(eq(visitTable.id, share.visitId!)).run();
    expect(await findActiveShare(share.token)).toBeUndefined();
  });

  it('compte ses vues', async () => {
    const share = linkVisit(visitOf('a'), null)!;
    recordShareView(share);
    recordShareView(share);
    expect((await listShares(ADMIN))[0]).toMatchObject({ views: 2, kind: 'visit' });
  });
});

describe('the one link of a visit', () => {
  it('is the same each time, whoever shares it, and shows the time without an end', () => {
    const first = linkVisit(visitOf('a'), null)!;
    expect(first).toMatchObject({ showTimes: true, placeLabel: null, expiresAt: null, showLive: false });
    expect(linkVisit(visitOf('a'), null)!.token).toBe(first.token);
    expect(linkVisit(visitOf('b'), null)!.token).not.toBe(first.token);
    expect(linkVisit(9999, null)).toBeUndefined();
  });

  it('is never one made with options, which stays as it was', async () => {
    const old = [
      oldLink({ placeLabel: 'Lyon' }),
      oldLink({ showTimes: false }),
      oldLink({ expiresAt: new Date(Date.now() + 86_400_000) }),
      oldLink({ expiresAt: new Date(0) }),
    ];
    const link = linkVisit(visitOf('a'), null)!;
    expect(old.map(share => share.token)).not.toContain(link.token);
    for (const share of old) expect(await findShareById(share.id)).toEqual(share);
    expect(await findActiveShare(old[3]!.token)).toBeUndefined();
  });

  it('is made again once revoked, at another address', () => {
    const first = linkVisit(visitOf('a'), null)!;
    deleteShare(first.id);
    expect(linkVisit(visitOf('a'), null)!.token).not.toBe(first.token);
  });

  it('opens a visit without a species: it was shared on purpose', async () => {
    const page = await publicShare(linkVisit(visitOf('c'), null)!, 'en');
    expect(page).toMatchObject({ kind: 'visit', visit: { species: [], timeline: { detections: [] } } });
  });
});

describe('who revokes a link', () => {
  it('lists to each account the links it may revoke', async () => {
    db()
      .insert(userTable)
      .values({
        id: 'watcher',
        name: 'watcher',
        email: 'watcher@oizo.invalid',
        role: 'observer',
        emailVerified: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .run();
    const own = linkVisit(visitOf('a'), 'watcher')!;
    const other = linkVisit(visitOf('b'), null)!;
    const site = linkSite({ siteId }, null)!;
    const ids = async (user: { id: string; role: string }, only?: number) =>
      (await listShares(user, only)).map(share => share.id).sort();

    expect(await ids(ADMIN)).toEqual([own.id, other.id, site.id].sort());
    expect(await ids(ADMIN, siteId)).toEqual([site.id]);
    expect(await ids({ id: 'someone', role: 'user' })).toEqual([own.id, other.id].sort());
    expect(await ids({ id: 'watcher', role: 'observer' })).toEqual([own.id]);
    db().delete(userTable).where(eq(userTable.id, 'watcher')).run();
  });
});

describe('lien vers un site', () => {
  it('montre ses espèces et ses visites identifiées, rien des autres sites', async () => {
    const share = linkSite({ siteId, placeLabel: ' Lyon ', showLive: true }, null)!;
    expect(share.placeLabel).toBe('Lyon');

    const page = await publicShare(share, 'fr');
    if (page?.kind !== 'site') throw new Error('site expected');
    expect(page.site.species.map(species => species.name).sort()).toEqual(['Pie bavarde', 'Rougegorge familier']);
    // The visit without a species stays private.
    expect(page.site.visits).toHaveLength(2);
    expect(page.site.totals).toMatchObject({ visits: 3, species: 2 });

    expect(await shareVisit(share, visitOf('b'))).toBeDefined();
    expect(await shareVisit(share, visitOf('c'))).toBeUndefined();
    expect(await shareVisit(share, visitOf('d'))).toBeUndefined();
    expect(await shareDetection(share, 'a')).toBeDefined();
    expect(await shareDetection(share, 'c')).toBeUndefined();
    expect(await shareDetection(share, 'd')).toBeUndefined();
  });

  it('refuses a site that does not exist', () => {
    expect(linkSite({ siteId: 9999 }, null)).toBeUndefined();
  });
});

describe('link preview', () => {
  // A week after the visits: their day is written in full, without "yesterday" and without the year.
  const NOW = new Date('2026-12-15T12:00:00');
  const siteName = () => db().select().from(siteTable).where(eq(siteTable.id, siteId)).get()!.name;

  it('says who came to a visit, then when, where and for how long', async () => {
    const page = await publicShare(oldLink({ placeLabel: 'Lyon' }), 'fr');
    if (page?.kind !== 'visit') throw new Error('visit expected');

    const preview = visitPreview('fr', translator('fr'), page, NOW);
    expect({ ...preview, description: plain(preview.description) }).toEqual({
      title: 'Pie bavarde',
      description: `Mardi 8 décembre · ${siteName()}, Lyon · Visite de 10 s`,
      imageId: page.visit.coverId,
      imageAlt: `Pie bavarde à ${siteName()}`,
    });
  });

  it('places the visit by the sun rather than by an hour, and gives its weather', async () => {
    db().update(siteTable).set({ latitude: 45.76, longitude: 4.84 }).where(eq(siteTable.id, siteId)).run();
    const page = await publicShare(linkVisit(visitOf('a'), null)!, 'en');
    if (page?.kind !== 'visit') throw new Error('visit expected');
    expect(page.visit.sun).not.toBeNull();

    const weather = { temperature: 4, humidity: 80, windSpeed: 5, weatherCode: 2 };
    const description = plain(
      visitPreview('en', translator('en'), { ...page, visit: { ...page.visit, weather } }, NOW).description,
    );
    expect(description).toMatch(/^Tuesday 8 December, .+ after sunrise · /);
    expect(description).toMatch(/ · 4°C, sunny spells$/);
    expect(description).not.toMatch(/\d:\d\d/);

    // Without times, nor the sun: only the day.
    const hidden = await publicShare(oldLink({ showTimes: false }), 'en');
    if (hidden?.kind !== 'visit') throw new Error('visit expected');
    expect(visitPreview('en', translator('en'), hidden, NOW).description).toMatch(/^Tuesday 8 December · /);
  });

  it('says a visit is still going on', async () => {
    const page = await publicShare(linkVisit(visitOf('a'), null)!, 'en');
    if (page?.kind !== 'visit') throw new Error('visit expected');
    const visit = { ...page.visit, inProgress: true, duration: null, endedAt: null };
    expect(visitPreview('en', translator('en'), { ...page, visit }, NOW).description).toContain(' · Visit in progress');
  });

  it('sums up a site: what and where, since when, the species seen most, its live image', async () => {
    const page = await publicShare(linkSite({ siteId, placeLabel: 'Lyon' }, null)!, 'en');
    if (page?.kind !== 'site') throw new Error('site expected');

    const preview = sitePreview('en', translator('en'), { ...page, site: { ...page.site, live: true } }, NOW);
    const [first, second] = page.site.species.map(species => species.name);
    expect(preview.title).toBe(siteName());
    expect(preview.description).toBe(
      `Feeder, Lyon · 3 visits and 2 species since 8 December · Most seen: ${first} and ${second} · Live image`,
    );
    const pictured = page.site.species.find(species => species.coverId);
    expect(preview.imageId).toBe(pictured?.coverId ?? null);
  });
});

describe('image of a link preview', () => {
  // A bird on a gray background, at a scale of the detection stream's 640×360.
  const scene = (scale: number) =>
    sharp({ create: { width: 640 * scale, height: 360 * scale, channels: 3, background: '#808080' } })
      .composite([
        {
          input: { create: { width: 60 * scale, height: 60 * scale, channels: 3, background: '#0000ff' } },
          left: 100 * scale,
          top: 150 * scale,
        },
      ])
      .jpeg()
      .toBuffer();
  const box: Box = [100 / 640, 150 / 360, 60 / 640, 60 / 360];
  const requested: string[] = [];
  let recordings = true;
  let slow = 0;
  const row = () => db().select().from(detectionTable).where(eq(detectionTable.id, 'a')).get()!;

  beforeEach(async () => {
    resetRecordingShifts();
    await useStorage('cache').removeItem('images:previews:a.jpg');
    requested.length = 0;
    recordings = true;
    slow = 0;
    db()
      .update(detectionTable)
      .set({ box, snapshotAt: new Date(1_765_000_000_000) })
      .where(eq(detectionTable.id, 'a'))
      .run();
    const [clean, recording] = await Promise.all([scene(1), scene(3)]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL) => {
        requested.push(input.pathname);
        await new Promise(resolve => setTimeout(resolve, slow));
        if (input.pathname.startsWith('/api/mangeoire/recordings/'))
          return recordings ? new Response(new Uint8Array(recording)) : new Response('', { status: 404 });
        if (input.pathname.endsWith('/snapshot-clean.webp')) return new Response(new Uint8Array(clean));
        return new Response('', { status: 404 });
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('is made from the recording’s frame, then kept', async () => {
    const first = (await sharePreviewImage(row()))!;
    expect(first.kept).toBe(true);
    expect(await sharp(first.data).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    expect(requested).toContain('/api/mangeoire/recordings/1765000000/snapshot.jpg');

    requested.length = 0;
    expect((await sharePreviewImage(row()))!.data).toEqual(first.data);
    expect(requested).toEqual([]);
  });

  it('falls back on the snapshot, made again each time', async () => {
    recordings = false;
    expect(await sharePreviewImage(row())).toMatchObject({ kept: false });

    // Frigate unreachable: the copied snapshot, if any.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await sharePreviewImage(row())).toBeNull();
    const path = detectionImagePath('a', 'snapshot.jpg')!;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await scene(1));
    expect(await sharePreviewImage(row())).toMatchObject({ kept: false });
  });

  it('does not wait long for Frigate, and keeps the recording’s once it comes', async () => {
    const path = detectionImagePath('a', 'snapshot.jpg')!;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await scene(1));
    slow = 100;

    expect(await sharePreviewImage(row(), { wait: 20 })).toMatchObject({ kept: false });
    await vi.waitFor(async () => expect(await useStorage('cache').hasItem('images:previews:a.jpg')).toBe(true));
    expect(await sharePreviewImage(row(), { wait: 20 })).toMatchObject({ kept: true });
  });

  it('is made as soon as the link is created', async () => {
    await prepareSharePreview(linkVisit(visitOf('a'), null)!);
    expect(await useStorage('cache').hasItem('images:previews:a.jpg')).toBe(true);
  });
});
