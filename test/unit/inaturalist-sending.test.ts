import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { H3Event } from 'nitro/h3';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cameraTable,
  detectionTable,
  inaturalistObservationTable,
  siteTable,
  speciesTable,
  visitSpeciesTable,
  visitTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import {
  identifyOnInaturalist,
  inaturalistVisit,
  sendToInaturalist,
  sentObservations,
} from '../../server/utils/inaturalist-observation';
import { photoTimes, videoPhotos } from '../../server/utils/inaturalist-video';
import {
  connectInaturalist,
  inaturalistAuthorizeUrl,
  saveInaturalistSettings,
} from '../../server/utils/integrations/inaturalist';
import { clipPath, detectionImagePath } from '../../server/utils/media-store';
import { seedSpecies } from '../../server/utils/species';
import { addAccount, emptyDatabase } from '../helpers';

const db = () => useDrizzle();
const speciesId = (scientificName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.scientificName, scientificName)).get()!.id;

const posted: { path: string; body: unknown }[] = [];
/** iNaturalist, answering for the willow tit and its genus; nothing here leaves the test. */
const inaturalist = async (input: URL | string, init?: RequestInit) => {
  const url = new URL(String(input));
  const path = url.pathname;
  if (path === '/oauth/token') return Response.json({ access_token: 'access', token_type: 'Bearer' });
  if (path === '/users/api_token') return Response.json({ api_token: 'jwt' });
  if (path === '/v1/users/me') return Response.json({ results: [{ login: 'gardener' }] });
  if (path === '/v1/taxa/13550')
    return Response.json({
      results: [
        {
          ancestors: [
            { id: 13547, name: 'Paridae', rank: 'family', preferred_common_name: 'Tits' },
            { id: 144351, name: 'Poecile', rank: 'genus' },
          ],
        },
      ],
    });
  if (path === '/v1/taxa')
    return Response.json({ results: [{ id: 13550, name: url.searchParams.get('q'), rank: 'species' }] });
  if (init?.method === 'POST') {
    posted.push({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    return Response.json({ id: 42 });
  }
  return Response.json({}, { status: 404 });
};

const event = () => new H3Event(new Request('http://oizo.test/'));
let visitId: number;
const montanus = () => speciesId('Poecile montanus');

beforeEach(async () => {
  emptyDatabase();
  posted.length = 0;
  seedSpecies();
  addAccount('gardener');
  vi.stubGlobal('fetch', vi.fn(inaturalist));
  saveInaturalistSettings({ clientId: 'app', clientSecret: 'secret' });
  const state = new URL(inaturalistAuthorizeUrl('https://oizo.test/back')).searchParams.get('state')!;
  await connectInaturalist({ code: 'code', state });

  const siteId = db()
    .insert(siteTable)
    .values({ name: 'Feeder', type: 'feeder', latitude: 48, longitude: 7, createdAt: new Date() })
    .returning()
    .get().id;
  const cameraId = db()
    .insert(cameraTable)
    .values({ siteId, frigateName: 'garden', createdAt: new Date(0) })
    .returning()
    .get().id;
  visitId = db()
    .insert(visitTable)
    .values({
      siteId,
      startedAt: new Date(10_000),
      endedAt: new Date(20_000),
      clipSavedAt: new Date(),
      clipRecordings: [],
      clipPreRoll: 0,
    })
    .returning()
    .get().id;
  db()
    .insert(detectionTable)
    .values({
      id: 'bird',
      cameraId,
      visitId,
      startedAt: new Date(12_000),
      endedAt: new Date(18_000),
      hasSnapshot: true,
      box: [0.4, 0.4, 0.1, 0.1],
      speciesId: montanus(),
      speciesScore: 0.5,
      alternatives: [
        { speciesId: montanus(), score: 0.5 },
        { speciesId: speciesId('Parus major'), score: 0.2 },
        { speciesId: speciesId('Poecile palustris'), score: 0.4 },
      ],
    })
    .run();
  db()
    .insert(visitSpeciesTable)
    .values({ visitId, speciesId: montanus(), birds: 1, detections: 1, score: 0.5, reviewed: false })
    .run();
  const snapshot = detectionImagePath('bird', 'snapshot.jpg')!;
  mkdirSync(dirname(snapshot), { recursive: true });
  writeFileSync(
    snapshot,
    await sharp({ create: { width: 640, height: 360, channels: 3, background: '#786' } })
      .jpeg()
      .toBuffer(),
  );
});
afterEach(() => vi.unstubAllGlobals());

const confirm = () => db().update(detectionTable).set({ reviewedAt: new Date() }).run();
const row = () => db().select().from(inaturalistObservationTable).get();

describe('a bird one is not sure of', () => {
  it('goes under its genus, with the note, then takes its species once confirmed', async () => {
    const [bird] = (await inaturalistVisit(event(), visitId)).species;
    expect(bird).toMatchObject({ blocker: null, confirmed: false, heard: false });
    expect(bird!.lookalikes).toEqual(['Willow tit', 'Marsh tit']);

    await expect(sendToInaturalist(event(), visitId, montanus(), 'gardener')).rejects.toMatchObject({ status: 409 });
    expect(posted).toEqual([]);

    await sendToInaturalist(event(), visitId, montanus(), 'gardener', { rank: 'genus', note: 'Marsh or willow?' });
    const { observation } = posted[0]!.body as { observation: { description: string } };
    expect(observation).toMatchObject({ taxon_id: 144351, species_guess: 'Poecile' });
    expect(observation.description).toMatch(/^Marsh or willow\?\n\n/);
    expect(posted.filter(({ path }) => path === '/v1/observation_photos')).toHaveLength(2);
    expect(row()).toMatchObject({ speciesId: montanus(), taxonRank: 'genus', taxonName: 'Poecile' });
    expect(sentObservations('en').latest[0]!.name).toBe('Poecile');
    // Sent, and still to confirm here.
    expect(db().select().from(detectionTable).get()!.reviewedAt).toBeNull();

    await expect(identifyOnInaturalist(event(), visitId, montanus())).rejects.toMatchObject({ status: 409 });
    confirm();
    posted.length = 0;
    await identifyOnInaturalist(event(), visitId, montanus());
    expect(posted).toHaveLength(1);
    expect(row()).toMatchObject({ taxonRank: 'species', taxonName: null });
    await identifyOnInaturalist(event(), visitId, montanus());
    expect(posted).toHaveLength(1);
  });

  it('is not sent without a photo that was chosen', async () => {
    confirm();
    const sending = sendToInaturalist(event(), visitId, montanus(), 'gardener', { photos: ['close', 3000] });
    await expect(sending).rejects.toMatchObject({ status: 409 });
    expect(posted).toEqual([]);
  });
});

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('photos taken from the video', () => {
  it('are spread over the presence of the bird, once each', () => {
    const few = photoTimes({ start: 2, end: 8 });
    const all = photoTimes({ start: 2, end: 8 }, true);
    expect(few.length).toBeLessThan(all.length);
    expect(all).toEqual(expect.arrayContaining(few));
    expect(Math.min(...all)).toBeGreaterThan(2000);
    expect(Math.max(...all)).toBeLessThan(8000);
    expect(photoTimes({ start: 2, end: 2 }, true)).toEqual([2000]);
  });

  it.skipIf(!hasFfmpeg)('are framed on the bird, never the whole image', async () => {
    const video = clipPath(visitId);
    mkdirSync(dirname(video), { recursive: true });
    execFileSync('ffmpeg', [
      ...['-hide_banner', '-loglevel', 'error', '-y'],
      ...['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=10:duration=10', '-c:v', 'libx264', video],
    ]);
    const bird = { id: 'bird', box: [0.4, 0.4, 0.1, 0.1] as [number, number, number, number] };
    const photos = await videoPhotos(visitId, bird, { more: false });
    expect(photos.map(({ at }) => at)).toEqual(photoTimes({ start: 2, end: 8 }));
    const { width, height } = await sharp(photos[0]!.path).metadata();
    expect(height).toBeLessThan(360);
    expect(width).toBeLessThan(640);
    // Past the end of the video, there is nothing to take.
    expect(await videoPhotos(visitId, bird, [60_000])).toEqual([]);
  });
});
