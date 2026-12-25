import { readFile } from 'node:fs/promises';
import { and, eq, gte, isNotNull, isNull, lt } from 'drizzle-orm';
import sharp from 'sharp';
import {
  type ExportBird,
  type ExportObservation,
  type ExportQuery,
  type ExportSummary,
  fileSlug,
  groupObservations,
  type InaturalistRow,
  inaturalistCsv,
  localParts,
  settledBird,
} from '../../shared/utils/export';
import type { Locale, Translate } from '../../shared/utils/locale';
import type { Box } from '../../shared/utils/visit';
import { detectionTable, inaturalistObservationTable, siteTable, speciesTable, visitTable } from '../database/schema';
import { cropToBox } from './crop';
import { useDrizzle } from './drizzle';
import { detectionImagePath, fileExists } from './media-store';
import { inaturalistAccount } from './integrations/inaturalist';
import { getSettings } from './settings';
import { speciesName } from './species';
import type { ZipEntry } from './zip';

// The observations of a period, as exports take them (`shared/utils/export.ts`), and iNaturalist's: a CSV for its
// importer, and the photos, which carry their time, place and species for its uploader.

const DAY = 86_400_000;

/** Every identified bird of the period's visits (a day around it: days are local), settled or not. */
const birdsOf = ({ from, to, site }: Pick<ExportQuery, 'from' | 'to' | 'site'>) => {
  const rows = useDrizzle()
    .select({
      detectionId: detectionTable.id,
      siteId: visitTable.siteId,
      speciesId: detectionTable.speciesId,
      startedAt: detectionTable.startedAt,
      endedAt: detectionTable.endedAt,
      visitId: visitTable.id,
      speciesScore: detectionTable.speciesScore,
      reviewedAt: detectionTable.reviewedAt,
      photoScore: detectionTable.photoScore,
      mediaSavedAt: detectionTable.mediaSavedAt,
      hasSnapshot: detectionTable.hasSnapshot,
      box: detectionTable.box,
    })
    .from(detectionTable)
    .innerJoin(visitTable, eq(detectionTable.visitId, visitTable.id))
    .innerJoin(speciesTable, eq(detectionTable.speciesId, speciesTable.id))
    .where(
      and(
        isNull(detectionTable.dismissedAt),
        isNotNull(detectionTable.speciesId),
        // A species without a scientific name cannot be named on a naturalist platform.
        isNotNull(speciesTable.scientificName),
        gte(detectionTable.startedAt, new Date(Date.parse(from) - DAY)),
        lt(detectionTable.startedAt, new Date(Date.parse(to) + 2 * DAY)),
        site ? eq(visitTable.siteId, site) : undefined,
      ),
    )
    .all();

  return rows.map(row => ({
    bird: {
      detectionId: row.detectionId,
      siteId: row.siteId,
      speciesId: row.speciesId!,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      visitId: row.visitId,
      speciesScore: row.speciesScore,
      reviewed: row.reviewedAt !== null,
      photoScore: row.photoScore,
      hasImage: row.mediaSavedAt !== null,
    } satisfies ExportBird,
    box: row.box,
  }));
};

/**
 * The species, days and sites already on iNaturalist, sent one bird at a time from a visit: `species|day|site`. The
 * export makes one observation per species, day and site, so any bird sent that day at that site covers the whole of
 * it. Both the species it was sent as and the one its bird has now count: a bird corrected after sending is still the
 * same bird.
 */
export const sentToInaturalist = (tz: string) => {
  const rows = useDrizzle()
    .select({
      sentAs: inaturalistObservationTable.speciesId,
      speciesId: detectionTable.speciesId,
      startedAt: detectionTable.startedAt,
      siteId: visitTable.siteId,
    })
    .from(inaturalistObservationTable)
    .innerJoin(detectionTable, eq(inaturalistObservationTable.detectionId, detectionTable.id))
    .innerJoin(visitTable, eq(detectionTable.visitId, visitTable.id))
    .all();
  return new Set(
    rows.flatMap(row => {
      const { day } = localParts(row.startedAt, tz);
      return [row.sentAs, row.speciesId].filter(id => id !== null).map(id => `${id}|${day}|${row.siteId}`);
    }),
  );
};

/** The observations of a period, with what they need to be written: species, sites, and the birds left out. */
export const exportObservations = (query: ExportQuery) => {
  const { sureSpeciesScore } = getSettings();
  const all = birdsOf(query);
  const inPeriod = all.filter(({ bird }) => {
    const { day } = localParts(bird.startedAt, query.tz);
    return day >= query.from && day <= query.to;
  });
  const settled = inPeriod.filter(({ bird }) => settledBird(bird, query.reliability, sureSpeciesScore));
  const grouped = groupObservations(
    settled.map(({ bird }) => bird),
    query,
  );
  // What was already sent from a visit is left out: iNaturalist would have it twice. Nothing is marked as sent here,
  // since the application cannot know whether the archive was imported.
  const sent = sentToInaturalist(query.tz);
  const observations = grouped.filter(
    observation => !sent.has(`${observation.speciesId}|${observation.day}|${observation.siteId}`),
  );

  const db = useDrizzle();
  const species = new Map(
    db
      .select()
      .from(speciesTable)
      .all()
      .map(row => [row.id, row]),
  );
  const sites = new Map(
    db
      .select()
      .from(siteTable)
      .all()
      .map(row => [row.id, row]),
  );
  const boxes = new Map(all.map(({ bird, box }) => [bird.detectionId, box]));

  return {
    observations,
    species,
    sites,
    boxes,
    leftOut: inPeriod.length - settled.length,
    alreadySent: grouped.length - observations.length,
  };
};
type Exported = ReturnType<typeof exportObservations>;

/** What an export would hold, before downloading it. */
export const exportSummary = (query: ExportQuery, locale: Locale): ExportSummary => {
  const { observations, species, sites, leftOut, alreadySent } = exportObservations(query);
  const counts = Map.groupBy(observations, observation => observation.speciesId);
  const siteIds = new Set(observations.map(observation => observation.siteId));

  return {
    observations: observations.length,
    species: [...counts]
      .map(([id, items]) => ({ id, name: speciesName(species.get(id)!, locale), observations: items.length }))
      .sort((a, b) => b.observations - a.observations || a.name.localeCompare(b.name, locale)),
    withoutPhoto: observations.filter(observation => !observation.cover.hasImage).length,
    unplacedSites: [...siteIds]
      .map(id => sites.get(id)!)
      .filter(site => site.latitude === null || site.longitude === null)
      .map(site => site.name),
    leftOut,
    alreadySent,
    geoprivacy: inaturalistAccount().geoprivacy,
  };
};

/** Said with every observation: how the picture was taken, how many birds, and who named them. */
export const observationDescription = (observation: ExportObservation, t: Translate) =>
  [
    t('export.description.camera'),
    t('export.description.birds', { count: observation.birds }),
    observation.together > 1 && t('export.description.together', { count: observation.together }),
    observation.reviewed
      ? t('export.description.reviewed')
      : t('export.description.model', { score: Math.round((observation.bestScore ?? 0) * 100) }),
  ]
    .filter(Boolean)
    .join(' ');

/**
 * The photo of an observation: the bird's crop copied into the application (from the recording when Frigate had it),
 * otherwise the snapshot cropped on its box with some of its surroundings. Nothing when its images are gone.
 */
const coverImage = async (detectionId: string, box: Box | null) => {
  const crop = detectionImagePath(detectionId, 'crop.jpg');
  if (fileExists(crop)) return readFile(crop!);
  const snapshot = detectionImagePath(detectionId, 'snapshot.jpg');
  if (!fileExists(snapshot)) return null;
  const image = await readFile(snapshot!);
  return box ? cropToBox(image, box, undefined, 0.5) : image;
};

/** Degrees as EXIF writes them: degrees, minutes and seconds, as rationals. */
const exifDegrees = (value: number) => {
  const absolute = Math.abs(value);
  const degrees = Math.floor(absolute);
  const minutes = Math.floor((absolute - degrees) * 60);
  const seconds = Math.round(((absolute - degrees) * 60 - minutes) * 60 * 10_000);
  return `${degrees}/1 ${minutes}/1 ${seconds}/10000`;
};

const xml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * XMP of a photo: its keyword is the scientific name, which iNaturalist's uploader reads to name the observation, and
 * its description the observation's.
 */
export const photoXmp = (scientificName: string, description: string) =>
  `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
  `<dc:subject><rdf:Bag><rdf:li>${xml(scientificName)}</rdf:li></rdf:Bag></dc:subject>` +
  `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xml(description)}</rdf:li></rdf:Alt></dc:description>` +
  `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/**
 * A photo with what iNaturalist's uploader reads in it: the local time it was taken (with its offset), the site's
 * position, and the species as a keyword. The uploader groups and fills observations from them.
 */
export const taggedPhoto = (
  image: Buffer,
  meta: {
    takenAt: Date;
    tz: string;
    latitude: number | null;
    longitude: number | null;
    scientificName: string;
    description: string;
  },
) => {
  const { day, time, offset } = localParts(meta.takenAt, meta.tz);
  const stamp = `${day.replaceAll('-', ':')} ${time}`;
  const placed = meta.latitude !== null && meta.longitude !== null;
  return sharp(image)
    .withExif({
      IFD0: { Software: 'Oizo', DateTime: stamp },
      IFD2: {
        DateTimeOriginal: stamp,
        DateTimeDigitized: stamp,
        OffsetTime: offset,
        OffsetTimeOriginal: offset,
        OffsetTimeDigitized: offset,
      },
      ...(placed && {
        IFD3: {
          GPSVersionID: '2 3 0 0',
          GPSLatitudeRef: meta.latitude! < 0 ? 'S' : 'N',
          GPSLatitude: exifDegrees(meta.latitude!),
          GPSLongitudeRef: meta.longitude! < 0 ? 'W' : 'E',
          GPSLongitude: exifDegrees(meta.longitude!),
        },
      }),
    })
    .withXmp(photoXmp(meta.scientificName, meta.description))
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
};

/** The archive's folder, and its file name with `.zip`. */
export const inaturalistArchiveName = ({ from, to }: Pick<ExportQuery, 'from' | 'to'>) =>
  from === to ? `oizo-inaturalist-${from}` : `oizo-inaturalist-${from}_${to}`;

/**
 * The files of an iNaturalist export, one after the other: the photos, then the CSV that names them. Each photo is
 * made when its turn comes, so the archive is written as it goes.
 */
export async function* inaturalistFiles(
  query: ExportQuery,
  t: Translate,
  exported: Exported = exportObservations(query),
): AsyncGenerator<ZipEntry> {
  const { observations, species, sites, boxes } = exported;
  const folder = inaturalistArchiveName(query);
  const severalSites = new Set(observations.map(observation => observation.siteId)).size > 1;
  const rows: InaturalistRow[] = [];
  const names = new Set<string>();
  // The same as for sending a bird: one setting for both (Settings › Integrations).
  const { geoprivacy } = inaturalistAccount();

  for (const observation of observations) {
    const { scientificName } = species.get(observation.speciesId)!;
    const site = sites.get(observation.siteId)!;
    const description = observationDescription(observation, t);
    const { cover } = observation;
    const { day, time } = localParts(cover.startedAt, query.tz);

    let photo: string | null = null;
    const image = cover.hasImage ? await coverImage(cover.detectionId, boxes.get(cover.detectionId) ?? null) : null;
    if (image) {
      const base = [day, fileSlug(scientificName!), severalSites && fileSlug(site.name)].filter(Boolean).join('_');
      let name = `${base}.jpg`;
      for (let index = 2; names.has(name); index++) name = `${base}-${index}.jpg`;
      names.add(name);
      photo = name;
      yield {
        name: `${folder}/photos/${name}`,
        modifiedAt: cover.startedAt,
        data: await taggedPhoto(image, {
          takenAt: cover.startedAt,
          tz: query.tz,
          latitude: site.latitude,
          longitude: site.longitude,
          scientificName: scientificName!,
          description,
        }),
      };
    }

    rows.push({
      scientificName: scientificName!,
      observedAt: `${day} ${time}`,
      description,
      latitude: site.latitude,
      longitude: site.longitude,
      geoprivacy,
      photo,
    });
  }

  yield { name: `${folder}/observations.csv`, data: Buffer.from(inaturalistCsv(rows), 'utf8') };
}
