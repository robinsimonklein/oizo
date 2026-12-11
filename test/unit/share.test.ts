import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { cameraTable, detectionTable, speciesTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import {
  createShare,
  deleteShare,
  findActiveShare,
  listShares,
  publicShare,
  recordShareView,
  shareDetection,
  shareVisit,
} from '../../server/utils/share';
import { seedSpecies } from '../../server/utils/species';
import { expiryDate } from '../../shared/utils/share';
import { at, detection, emptyDatabase, identifyAs } from '../helpers';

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
    const share = (await createShare({ visitId: visitOf('a') }, null))!;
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
    const share = (await createShare({ visitId: visitOf('a'), showTimes: false }, null))!;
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
    const shown = await publicShare((await createShare({ visitId: visitOf('a') }, null))!, 'fr');
    if (shown?.kind !== 'visit') throw new Error('visit expected');
    expect(shown.visit.timeline).toMatchObject({
      startedAt: at(0).toISOString(),
      species: [{ name: 'Pie bavarde', score: null, toReview: false }],
      detections: [{ id: 'a', startedAt: at(0).toISOString(), endedAt: at(10).toISOString(), speciesScore: null }],
    });

    const hidden = await publicShare((await createShare({ visitId: visitOf('a'), showTimes: false }, null))!, 'fr');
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
    const expiring = (await createShare({ visitId: visitOf('a'), expiry: 'day' }, null, now))!;
    expect(expiring.expiresAt).toEqual(expiryDate('day', now));
    expect(await findActiveShare(expiring.token, now)).toBeDefined();
    expect(await findActiveShare(expiring.token, new Date(now.getTime() + 2 * 86_400_000))).toBeUndefined();

    const revoked = (await createShare({ visitId: visitOf('a') }, null))!;
    deleteShare(revoked.id);
    expect(await findActiveShare(revoked.token)).toBeUndefined();
  });

  it('disparaît avec sa visite', async () => {
    const share = (await createShare({ visitId: visitOf('a') }, null))!;
    db().update(detectionTable).set({ visitId: null }).where(eq(detectionTable.id, 'a')).run();
    db().delete(visitTable).where(eq(visitTable.id, share.visitId!)).run();
    expect(await findActiveShare(share.token)).toBeUndefined();
  });

  it('compte ses vues', async () => {
    const share = (await createShare({ visitId: visitOf('a') }, null))!;
    recordShareView(share);
    recordShareView(share);
    expect((await listShares({ visitId: share.visitId! }, 'fr'))[0]).toMatchObject({ views: 2, kind: 'visit' });
  });
});

describe('lien vers un site', () => {
  it('montre ses espèces et ses visites identifiées, rien des autres sites', async () => {
    const share = (await createShare({ siteId, placeLabel: ' Lyon ', showLive: true }, null))!;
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

  it('n’accepte pas une visite et un site à la fois, ni une cible absente', async () => {
    await expect(createShare({ siteId, visitId: visitOf('a') }, null)).rejects.toThrow();
    expect(await createShare({ siteId: 9999 }, null)).toBeUndefined();
  });

  it('n’active l’image en direct que pour un site', async () => {
    const share = (await createShare({ visitId: visitOf('a'), showLive: true }, null))!;
    expect(share.showLive).toBe(false);
  });
});
