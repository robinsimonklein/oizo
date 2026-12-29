import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { H3Event } from 'nitro/h3';
import {
  detectionTable,
  inaturalistObservationTable,
  siteTable,
  speciesTable,
  visitTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { translator } from '../../server/utils/i18n';
import { ingestDetection } from '../../server/utils/ingest';
import {
  forgetDeletedObservations,
  identifyOnInaturalist,
  inaturalistVisit,
  sendToInaturalist,
  visitObservations,
} from '../../server/utils/inaturalist-observation';
import { disconnectInaturalist, saveInaturalistSettings } from '../../server/utils/integrations/inaturalist';
import { writeIntegration } from '../../server/utils/integrations/store';
import { detectionImagePath } from '../../server/utils/media-store';
import {
  exportSummary,
  inaturalistArchiveName,
  inaturalistFiles,
  observationDescription,
} from '../../server/utils/observation-export';
import { seedSpecies } from '../../server/utils/species';
import { type ZipEntry, zipChunks } from '../../server/utils/zip';
import {
  type ExportBird,
  exportQuerySchema,
  fileSlug,
  groupObservations,
  inaturalistCsv,
  localParts,
} from '../../shared/utils/export';
import { at, detection, emptyDatabase, identifyAs, addAccount } from '../helpers';

const PARIS = 'Europe/Paris';

const bird = (detectionId: string, seconds: number, rest: Partial<ExportBird> = {}): ExportBird => ({
  detectionId,
  siteId: 1,
  speciesId: 1,
  startedAt: at(seconds),
  endedAt: at(seconds + 10),
  visitId: 1,
  speciesScore: 0.9,
  reviewed: false,
  photoScore: null,
  hasImage: true,
  ...rest,
});

describe('days and times', () => {
  it('gives a moment’s local day, time and offset', () => {
    expect(localParts(new Date('2026-12-08T23:30:00Z'), PARIS)).toEqual({
      day: '2026-12-09',
      time: '00:30:00',
      offset: '+01:00',
    });
    expect(localParts(new Date('2026-07-01T12:00:00Z'), PARIS).offset).toBe('+02:00');
    expect(localParts(new Date('2026-07-01T12:00:00Z'), 'UTC').offset).toBe('+00:00');
    expect(localParts(new Date('2026-07-01T12:00:00Z'), 'America/New_York').offset).toBe('-04:00');
  });

  it('accepts a year at most, in order, in a real time zone', () => {
    const query = { from: '2026-01-01', to: '2026-12-31', tz: PARIS };
    expect(exportQuerySchema.parse(query)).toMatchObject({ reliability: 'sure' });
    expect(exportQuerySchema.safeParse({ ...query, to: '2027-01-02' }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ ...query, from: '2027-01-01' }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ ...query, tz: 'Mars/Olympus' }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ ...query, from: '2026-02-30' }).success).toBe(false);
  });
});

describe('observations', () => {
  const period = { from: '2026-12-08', to: '2026-12-09', tz: PARIS };

  it('makes one per species, per local day and per site', () => {
    const observations = groupObservations(
      [
        bird('a', 0),
        bird('b', 600, { visitId: 2 }),
        bird('c', 700, { speciesId: 2 }),
        bird('d', 800, { siteId: 2 }),
        // The next day in Paris, although still the 8th in UTC.
        bird('e', 14 * 3600, { visitId: 3 }),
        // Out of the period.
        bird('f', 2 * 86_400),
      ],
      period,
    );

    expect(observations.map(item => [item.day, item.siteId, item.speciesId, item.birds, item.visits])).toEqual([
      ['2026-12-08', 1, 1, 2, 2],
      ['2026-12-08', 1, 2, 1, 1],
      ['2026-12-08', 2, 1, 1, 1],
      ['2026-12-09', 1, 1, 1, 1],
    ]);
  });

  it('is shown by its sharpest photo, and counts the birds seen at once', () => {
    const [observation] = groupObservations(
      [
        bird('blurred', 0, { photoScore: 5, reviewed: true }),
        bird('sharp', 5, { photoScore: 30 }),
        bird('gone', 8, { photoScore: 90, hasImage: false }),
        bird('later', 100),
      ],
      period,
    );
    expect(observation).toMatchObject({ birds: 4, together: 3, reviewed: true, bestScore: 0.9 });
    expect(observation!.cover.detectionId).toBe('sharp');
  });

  it('says how it was seen and named', () => {
    const t = translator('en');
    const [observation] = groupObservations([bird('a', 0, { speciesScore: 0.83 }), bird('b', 5)], period);
    expect(observationDescription(observation!, t)).toBe(
      'Photographed by a fixed camera at a garden feeder and recorded with Oizo. Seen 2 times that day. ' +
        'Up to 2 birds at once. ' +
        'Species suggested by an image classifier (90% confident), not checked by hand.',
    );
  });
});

describe('iNaturalist CSV', () => {
  it('follows the columns of the importer, quoting only what must be', () => {
    const csv = inaturalistCsv([
      {
        scientificName: 'Parus major',
        observedAt: '2026-12-08 11:00:00',
        description: 'Two birds, "at once".',
        latitude: 48.1,
        longitude: -7.25,
        geoprivacy: 'obscured',
        photo: '2026-12-08_parus-major.jpg',
      },
      {
        scientificName: 'Erithacus rubecula',
        observedAt: '2026-12-08 12:00:00',
        description: 'One bird.',
        latitude: null,
        longitude: null,
        geoprivacy: 'open',
        photo: null,
      },
    ]);
    expect(csv.split('\r\n')).toEqual([
      'Taxon name,Date observed,Description,Place name,Latitude,Longitude,Tags,Geoprivacy',
      'Parus major,2026-12-08 11:00:00,"Two birds, ""at once"".",,48.100000,-7.250000,"Oizo, 2026-12-08_parus-major.jpg",obscured',
      'Erithacus rubecula,2026-12-08 12:00:00,One bird.,,,,Oizo,',
      '',
    ]);
  });

  it('names files after scientific names', () => {
    expect(fileSlug('Parus major')).toBe('parus-major');
    expect(fileSlug('Jardin de Mémé')).toBe('jardin-de-meme');
  });
});

/** The files of an archive, read back from its central directory. */
const unzip = (archive: Buffer) => {
  const end = archive.length - 22;
  expect(archive.readUInt32LE(end)).toBe(0x06054b50);
  const count = archive.readUInt16LE(end + 10);
  let cursor = archive.readUInt32LE(end + 16);
  const files: Record<string, Buffer> = {};
  for (let index = 0; index < count; index++) {
    expect(archive.readUInt32LE(cursor)).toBe(0x02014b50);
    const size = archive.readUInt32LE(cursor + 24);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const name = archive.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    const local = archive.readUInt32LE(cursor + 42);
    const start = local + 30 + archive.readUInt16LE(local + 26);
    files[name] = archive.subarray(start, start + size);
    cursor += 46 + nameLength;
  }
  return files;
};

const collect = async (entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>) => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of zipChunks(entries)) chunks.push(chunk);
  return Buffer.concat(chunks);
};

describe('ZIP archive', () => {
  it('holds its files as they are, names in UTF-8', async () => {
    const files = unzip(
      await collect([
        { name: 'a.txt', data: Buffer.from('hello') },
        { name: 'dossier/é.txt', data: Buffer.from('') },
      ]),
    );
    expect(Object.keys(files)).toEqual(['a.txt', 'dossier/é.txt']);
    expect(files['a.txt']!.toString()).toBe('hello');
  });
});

describe('export of the database', () => {
  const idOf = (englishName: string) =>
    useDrizzle().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;
  const query = exportQuerySchema.parse({ from: '2026-12-08', to: '2026-12-08', tz: PARIS });

  beforeEach(async () => {
    emptyDatabase();
    seedSpecies();
    const db = useDrizzle();
    ingestDetection(detection('tit-1', 0, 10));
    identifyAs('tit-1', idOf('Great tit'), 0.95);
    ingestDetection(detection('tit-2', 30, 40));
    identifyAs('tit-2', idOf('Great tit'), 0.5, { reviewedAt: new Date() });
    // Not sure enough, and not checked.
    ingestDetection(detection('robin', 60, 70));
    identifyAs('robin', idOf('European robin'), 0.5);
    db.update(siteTable).set({ latitude: 48.0583, longitude: 7.355 }).run();
    db.update(detectionTable).set({ mediaSavedAt: new Date() }).where(eq(detectionTable.id, 'tit-1')).run();

    const crop = detectionImagePath('tit-1', 'crop.jpg')!;
    mkdirSync(dirname(crop), { recursive: true });
    writeFileSync(
      crop,
      await sharp({ create: { width: 40, height: 40, channels: 3, background: '#a85' } })
        .jpeg()
        .toBuffer(),
    );
  });

  it('sums up what it holds and what it leaves out', () => {
    expect(exportSummary(query, 'en')).toMatchObject({
      observations: 1,
      species: [{ name: 'Great tit', observations: 1 }],
      withoutPhoto: 0,
      unplacedSites: [],
      leftOut: 1,
      geoprivacy: 'obscured',
    });
    expect(exportSummary({ ...query, reliability: 'reviewed' }, 'en')).toMatchObject({ observations: 1, leftOut: 2 });
  });

  // A bird sent to iNaturalist from its visit, as `species` (its observation number: `id`).
  const sendFromVisit = (detectionId: string, species: string, id = 1) =>
    useDrizzle()
      .insert(inaturalistObservationTable)
      .values({ observationId: id, detectionId, speciesId: idOf(species), sentAt: new Date() })
      .run();

  it('counts a bird corrected after it was sent as sent, under its new species too', async () => {
    // Sent as a robin, then corrected: from the visit, it cannot be sent again as a great tit.
    sendFromVisit('robin', 'European robin');
    identifyAs('robin', idOf('Great tit'), 0.5, { reviewedAt: new Date() });
    writeIntegration('inaturalist', { config: { accessToken: 'token' }, connectedAt: new Date() });
    const event = new H3Event(new Request('http://oizo.test/'));
    const visitId = useDrizzle().select().from(detectionTable).where(eq(detectionTable.id, 'robin')).get()!.visitId!;
    const window = await inaturalistVisit(event, visitId);
    expect(window.species.find(item => item.id === idOf('Great tit'))?.sent).toMatchObject({ observationId: 1 });
    await expect(sendToInaturalist(event, visitId, idOf('Great tit'), 'user')).rejects.toMatchObject({ status: 409 });
  });

  it('tells iNaturalist the species a sent bird was corrected to, only when asked', async () => {
    sendFromVisit('robin', 'European robin');
    // The visit's other great tits are confirmed too, as for sending.
    for (const id of ['robin', 'tit-1', 'tit-2']) identifyAs(id, idOf('Great tit'), 0.5, { reviewedAt: new Date() });
    writeIntegration('inaturalist', {
      config: { accessToken: 'token', apiToken: 'jwt', apiTokenExpiresAt: Date.now() + 60_000 },
      connectedAt: new Date(),
    });
    useDrizzle().update(visitTable).set({ endedAt: new Date() }).run();
    const event = new H3Event(new Request('http://oizo.test/'));
    const visitId = useDrizzle().select().from(detectionTable).where(eq(detectionTable.id, 'robin')).get()!.visitId!;
    const told = () => visitObservations(['robin'], 'en')[0]!.name;
    expect(told()).toBe('European robin');

    const identified: unknown[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url);
      if (pathname === '/v1/taxa')
        return Response.json({ results: [{ id: 9, name: 'Parus major', rank: 'species', is_active: true }] });
      if (pathname === '/v1/identifications') identified.push(JSON.parse(init.body as string));
      return Response.json({ id: 1 });
    });
    try {
      await identifyOnInaturalist(event, visitId, idOf('Great tit'));
      // Already told: nothing more goes out.
      await identifyOnInaturalist(event, visitId, idOf('Great tit'));
    } finally {
      vi.unstubAllGlobals();
    }
    expect(identified).toEqual([{ identification: { observation_id: 1, taxon_id: 9 } }]);
    expect(told()).toBe('Great tit');
  });

  it('forgets what was deleted on iNaturalist, only when iNaturalist says so', async () => {
    const deleted = () => Response.json({ total_results: 2, page: 1, per_page: 500, results: [999, 1] });
    let answer: () => Response = deleted;
    const asked: URL[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(new URL(url));
      return answer();
    });
    const kept = () => visitObservations(['robin', 'tit-2'], 'en').map(item => item.observationId);
    const connect = () =>
      writeIntegration('inaturalist', {
        config: { accessToken: 'token', apiToken: 'jwt', apiTokenExpiresAt: Date.now() + 60_000 },
        connectedAt: new Date(),
      });
    try {
      // Nothing sent, then not connected: nothing is asked.
      connect();
      expect(await forgetDeletedObservations()).toBe(0);
      disconnectInaturalist();
      sendFromVisit('robin', 'European robin', 1);
      sendFromVisit('tit-2', 'Great tit', 2);
      expect(await forgetDeletedObservations()).toBe(0);
      expect(asked).toEqual([]);

      // A failure or an unexpected answer forgets nothing.
      connect();
      for (const failing of [
        () => Response.json({ error: 'down' }, { status: 503 }),
        () => Response.json({ results: null }),
        () => new Response('<html>'),
      ]) {
        answer = failing;
        await expect(forgetDeletedObservations()).rejects.toThrow();
        expect(kept()).toHaveLength(2);
      }

      answer = deleted;
      expect(await forgetDeletedObservations()).toBe(1);
      expect(kept()).toEqual([2]);
      const { pathname, searchParams } = asked.at(-1)!;
      expect(pathname).toBe('/v1/observations/deleted');
      // Two days before the oldest observation sent.
      const margin = Date.now() - new Date(searchParams.get('since')!).getTime();
      expect(margin / 86_400_000).toBeCloseTo(2, 2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends an observation into projects, and keeps it when one refuses it', async () => {
    for (const id of ['tit-1', 'tit-2']) {
      identifyAs(id, idOf('Great tit'), 0.95, { reviewedAt: new Date() });
      const snapshot = detectionImagePath(id, 'snapshot.jpg')!;
      mkdirSync(dirname(snapshot), { recursive: true });
      writeFileSync(snapshot, readFileSync(detectionImagePath('tit-1', 'crop.jpg')!));
    }
    writeIntegration('inaturalist', {
      config: { accessToken: 'token', apiToken: 'jwt', apiTokenExpiresAt: Date.now() + 60_000 },
      connectedAt: new Date(),
    });
    addAccount('ada');
    const asked: number[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url);
      if (pathname === '/v1/taxa')
        return Response.json({ results: [{ id: 1, name: 'Parus major', rank: 'species', is_active: true }] });
      if (pathname !== '/v1/project_observations') return Response.json({ id: 42 });
      const { project_id: id } = JSON.parse(init.body as string);
      asked.push(id);
      return id === 2 ? Response.json({ error: 'refused' }, { status: 422 }) : Response.json({ id: 5 });
    });
    const event = new H3Event(new Request('http://oizo.test/'));
    const visitId = useDrizzle().select().from(detectionTable).where(eq(detectionTable.id, 'tit-2')).get()!.visitId!;
    useDrizzle().update(visitTable).set({ endedAt: new Date() }).run();
    const projects = [
      { id: 1, title: 'Bird Feeders' },
      { id: 2, title: 'Closed' },
    ];
    try {
      const sending = await sendToInaturalist(event, visitId, idOf('Great tit'), 'ada', { projects });
      expect(sending).toEqual({ sound: null, refusedBy: [projects[1]] });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(asked).toEqual([1, 2]);
    const { species } = await inaturalistVisit(event, visitId);
    expect(species.find(item => item.id === idOf('Great tit'))?.sent).toMatchObject({
      observationId: 42,
      projects: [projects[0]],
    });
    // What the visit's page shows.
    expect(visitObservations(['tit-1', 'tit-2'], 'fr')).toEqual([
      expect.objectContaining({
        observationId: 42,
        name: 'Mésange charbonnière',
        detectionId: expect.any(String),
        projects: [projects[0]],
      }),
    ]);
    expect(visitObservations(['robin'], 'fr')).toEqual([]);
  });

  it('gives photos their time, place and species, then the CSV naming them', async () => {
    const folder = inaturalistArchiveName(query);
    const files = unzip(await collect(inaturalistFiles(query, translator('en'))));
    expect(Object.keys(files)).toEqual([`${folder}/photos/2026-12-08_parus-major.jpg`, `${folder}/observations.csv`]);

    const photo = files[`${folder}/photos/2026-12-08_parus-major.jpg`]!;
    const { exif, xmp } = await sharp(photo).metadata();
    const raw = exif!.toString('latin1');
    expect(raw).toContain('2026:12:08 11:00:00');
    expect(raw).toContain('+01:00');
    expect(xmp!.toString()).toContain('<rdf:li>Parus major</rdf:li>');

    const csv = files[`${folder}/observations.csv`]!.toString().split('\r\n');
    expect(csv[1]).toMatch(
      /^Parus major,2026-12-08 11:00:00,Photographed .* Seen 2 times that day\. Species checked by the observer\.,,48\.058300,7\.355000,"Oizo, 2026-12-08_parus-major\.jpg",obscured$/,
    );
  });

  it('shows positions as the iNaturalist integration says, as for sending', async () => {
    saveInaturalistSettings({ geoprivacy: 'private' });
    expect(exportSummary(query, 'en').geoprivacy).toBe('private');
    const files = unzip(await collect(inaturalistFiles(query, translator('en'))));
    const csv = files[`${inaturalistArchiveName(query)}/observations.csv`]!.toString().split('\r\n');
    expect(csv[1]).toMatch(/,private$/);
  });
});
