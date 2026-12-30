import { readFile } from 'node:fs/promises';
import { and, count, desc, eq, inArray, min } from 'drizzle-orm';
import type { H3Event } from 'nitro/h3';
import {
  inaturalistBlocker,
  type InaturalistExtras,
  type InaturalistPhoto,
  type InaturalistProject,
  type InaturalistSending,
  type InaturalistSoundResult,
  type InaturalistVisit,
  inaturalistUrl,
  observationFor,
  type VisitObservation,
  observationBody,
  observationNote,
  type WiderTaxon,
} from '../../shared/utils/inaturalist';
import type { SentObservation } from '../../shared/utils/integrations';
import type { Locale } from '../../shared/utils/locale';
import { detectionTable, inaturalistObservationTable, speciesTable, visitTable } from '../database/schema';
import { fetchObservationPhotos, observationPhotos } from './bird-image';
import { useDrizzle } from './drizzle';
import { httpError, requestLocale, TranslatedError, translatorFor } from './i18n';
import {
  addInaturalistSound,
  addToInaturalistProject,
  createInaturalistObservation,
  deletedInaturalistObservations,
  deleteInaturalistObservation,
  identifyInaturalistObservation,
  inaturalistAccount,
  inaturalistTaxon,
} from './integrations/inaturalist';
import {
  cutInaturalistSound,
  heardWithin,
  inaturalistSoundClip,
  inaturalistSoundOffer,
  removeInaturalistSounds,
} from './inaturalist-sound';
import { widerTaxa } from './inaturalist-taxa';
import { removeInaturalistPhotos, videoPhotos } from './inaturalist-video';
import { detectionImagePath, fileExists } from './media-store';
import { getSettings } from './settings';
import { nameColumn, speciesName } from './species';
import { toVisit, visitWith } from './visit';

// Sending a species of a visit to iNaturalist. Always asked by a person, one species at a time, and only once a person
// confirmed that species, or under the genus or the family they chose: iNaturalist does not take what a machine posts by
// itself.

const loadVisit = async (event: H3Event, id: number) => {
  const visit = await useDrizzle().query.visitTable.findFirst({ where: { id }, with: visitWith });
  if (!visit) throw httpError(event, 404, 'errors.visitNotFound');
  return visit;
};

/** The observations already sent for a visit, by species: those of its detections. */
const sentOf = (detectionIds: string[]) => {
  if (!detectionIds.length) return [];
  return useDrizzle()
    .select()
    .from(inaturalistObservationTable)
    .where(inArray(inaturalistObservationTable.detectionId, detectionIds))
    .all();
};

/** The observations sent from a visit, for its page. */
export const visitObservations = (detectionIds: string[], locale: Locale): VisitObservation[] => {
  const names = new Map(
    useDrizzle()
      .select({ id: speciesTable.id, name: nameColumn(locale) })
      .from(speciesTable)
      .all()
      .map(({ id, name }) => [id, name]),
  );
  return sentOf(detectionIds).map(
    ({ observationId, detectionId, speciesId, taxonRank, taxonName, sentAt, projects }) => ({
      observationId,
      detectionId,
      speciesId,
      taxonRank,
      taxonName,
      name: names.get(speciesId) ?? '',
      url: inaturalistUrl(observationId),
      sentAt: sentAt.toISOString(),
      projects,
    }),
  );
};

/** The observations sent of a species' birds, as they are named here now, on a site or on all; the latest first. */
export const speciesObservations = (speciesId: number, siteId?: number) =>
  useDrizzle()
    .select({
      observationId: inaturalistObservationTable.observationId,
      speciesId: inaturalistObservationTable.speciesId,
      taxonRank: inaturalistObservationTable.taxonRank,
    })
    .from(inaturalistObservationTable)
    .innerJoin(detectionTable, eq(detectionTable.id, inaturalistObservationTable.detectionId))
    .innerJoin(visitTable, eq(visitTable.id, detectionTable.visitId))
    .where(
      and(eq(detectionTable.speciesId, speciesId), siteId === undefined ? undefined : eq(visitTable.siteId, siteId)),
    )
    .orderBy(desc(detectionTable.startedAt))
    .all();

// How many of the latest observations the settings show.
const LATEST = 3;

/** What was sent from here, for iNaturalist's page in the settings. */
export const sentObservations = (locale: Locale): { total: number; latest: SentObservation[] } => {
  const db = useDrizzle();
  const latest = db
    .select({
      observationId: inaturalistObservationTable.observationId,
      detectionId: inaturalistObservationTable.detectionId,
      sentAt: inaturalistObservationTable.sentAt,
      taxonName: inaturalistObservationTable.taxonName,
      name: nameColumn(locale),
    })
    .from(inaturalistObservationTable)
    .innerJoin(speciesTable, eq(speciesTable.id, inaturalistObservationTable.speciesId))
    .orderBy(desc(inaturalistObservationTable.sentAt))
    .limit(LATEST)
    .all();
  return {
    total: db.select({ total: count() }).from(inaturalistObservationTable).get()?.total ?? 0,
    latest: latest.map(({ sentAt, taxonName, name, ...row }) => ({
      ...row,
      name: taxonName ?? name,
      url: inaturalistUrl(row.observationId),
      sentAt: sentAt.toISOString(),
    })),
  };
};

type DetectionRow = Awaited<ReturnType<typeof loadVisit>>['detections'][number];

/** The species of a genus the model hesitated between for a species' birds, that one first; empty without another. */
const lookalikesOf = (detections: DetectionRow[], speciesId: number, locale: Locale) => {
  const ids = new Set([
    speciesId,
    ...detections
      .filter(detection => detection.speciesId === speciesId)
      .flatMap(detection => detection.alternatives ?? [])
      .sort((a, b) => b.score - a.score)
      .map(alternative => alternative.speciesId),
  ]);
  const rows = useDrizzle()
    .select()
    .from(speciesTable)
    .where(inArray(speciesTable.id, [...ids]))
    .all();
  const genusOf = (id: number) => rows.find(row => row.id === id)?.scientificName?.split(' ')[0];
  const alike = [...ids].filter(id => genusOf(id) && genusOf(id) === genusOf(speciesId));
  return alike.length > 1
    ? alike.map(id =>
        speciesName(
          rows.find(row => row.id === id)!,
          locale,
        ),
      )
    : [];
};

/** What the sending window of a visit shows: each species, whether it can be sent, and what was sent already. */
export const inaturalistVisit = async (event: H3Event, id: number): Promise<InaturalistVisit> => {
  const visit = await loadVisit(event, id);
  const summary = toVisit(visit, requestLocale(event));
  const sent = sentOf(visit.detections.map(detection => detection.id));

  return {
    ...inaturalistAccount(),
    placed: visit.site.latitude !== null && visit.site.longitude !== null,
    species: summary.species.flatMap(group => {
      if (group.id === null) return [];
      const row = observationFor(sent, visit.detections, group.id);
      return {
        id: group.id,
        name: group.name ?? '',
        scientificName: group.scientificName ?? '',
        coverId: group.coverId,
        coverBox: group.coverBox,
        blocker: inaturalistBlocker(summary, group, 'genus'),
        confirmed: !inaturalistBlocker(summary, group),
        lookalikes: lookalikesOf(visit.detections, group.id, requestLocale(event)),
        heard: !!inaturalistSoundClip(id, group.id),
        sent: row
          ? {
              observationId: row.observationId,
              url: inaturalistUrl(row.observationId),
              sentAt: row.sentAt.toISOString(),
              projects: row.projects,
            }
          : null,
      };
    }),
  };
};

/**
 * The photos of an observation, its bird close then in its surroundings (`observationPhotos`): from the best frame
 * Frigate has, at its full size, otherwise from the snapshot copied into the application, whole without a box.
 */
const photosOf = async (detection: DetectionRow) => {
  const { frigateUrl } = getSettings();
  if (frigateUrl && detection.box) {
    const frame = { box: detection.box, snapshotAt: detection.snapshotAt };
    const photos = await fetchObservationPhotos(frigateUrl, detection, frame).catch(() => null);
    if (Array.isArray(photos)) return photos;
  }
  const path = detectionImagePath(detection.id, 'snapshot.jpg');
  if (!fileExists(path)) return null;
  const snapshot = await readFile(path!);
  return detection.box ? observationPhotos(snapshot, detection.box) : [new Uint8Array(snapshot)];
};

/** The photos a person chose for an observation, in their order. Empty when one of the video can no longer be had. */
const chosenPhotos = async (visitId: number, detection: DetectionRow, chosen?: InaturalistPhoto[]) => {
  const own = !chosen || chosen.some(photo => typeof photo !== 'number') ? await photosOf(detection) : null;
  if (!chosen) return own ?? [];
  const times = [...new Set(chosen.filter(photo => typeof photo === 'number'))];
  const taken = times.length ? await videoPhotos(visitId, detection, times) : [];
  if (taken.length < times.length) return [];
  const photos = await Promise.all(
    chosen.map(async photo => {
      if (typeof photo !== 'number') return own?.[photo === 'close' ? 0 : 1];
      const path = taken.find(({ at }) => at === photo)?.path;
      return path && new Uint8Array(await readFile(path));
    }),
  );
  return photos.filter(photo => !!photo);
};

/** The bird whose images and sound would be sent for a species of a visit. */
export const observedBird = async (event: H3Event, visitId: number, speciesId: number) => {
  const visit = await loadVisit(event, visitId);
  const group = toVisit(visit).species.find(item => item.id === speciesId);
  const detection = visit.detections.find(item => item.id === group?.coverId);
  if (!group?.scientificName || !detection) throw httpError(event, 404, 'errors.visitNotFound');
  return { id: detection.id, box: detection.box, scientificName: group.scientificName };
};

// A species being sent: a second request for it must not create a second observation.
const sending = new Set<string>();

/** Adds the passage cut for an observation just sent. Its failure leaves the observation without it. */
const sendSound = async (observationId: number, path: string): Promise<InaturalistSoundResult> => {
  try {
    await addInaturalistSound(observationId, new Uint8Array(await readFile(path)));
    return 'sent';
  } catch {
    return 'failed';
  }
};

/** Adds an observation just sent to projects, and keeps those that took it. Answers those that did not. */
const sendToProjects = async (observationId: number, projects: InaturalistProject[]) => {
  const refusedBy: InaturalistProject[] = [];
  for (const project of projects) {
    try {
      await addToInaturalistProject(observationId, project.id);
    } catch {
      refusedBy.push(project);
    }
  }
  const taken = projects.filter(project => !refusedBy.includes(project));
  if (taken.length)
    useDrizzle()
      .update(inaturalistObservationTable)
      .set({ projects: taken })
      .where(eq(inaturalistObservationTable.observationId, observationId))
      .run();
  return refusedBy;
};

/**
 * Sends a species of a visit to iNaturalist, as the connected account: under its own name or a wider `rank`, with the
 * person's note and the photos they chose, with its sound when `sound` (this passage, or the one proposed), and into `projects`.
 * The last two are added once the observation stands on its photos, the projects at the end since their rules may ask for
 * a sound: when one fails, the observation stays and the answer says what is missing.
 */
export const sendToInaturalist = async (
  event: H3Event,
  visitId: number,
  speciesId: number,
  userId: string,
  { rank = 'species', note, photos: chosen, sound = false, projects = [] }: InaturalistExtras = {},
): Promise<InaturalistSending> => {
  const account = inaturalistAccount();
  if (!account.connected) throw httpError(event, 409, 'errors.inaturalistNotConnected');

  const visit = await loadVisit(event, visitId);
  const summary = toVisit(visit);
  const group = summary.species.find(item => item.id === speciesId);
  if (!group?.scientificName) throw httpError(event, 404, 'errors.visitNotFound');
  const blocker = inaturalistBlocker(summary, group, rank);
  if (blocker) throw httpError(event, 409, `inaturalist.blocker.${blocker}`);
  const { latitude, longitude } = visit.site;
  if (latitude === null || longitude === null) throw httpError(event, 409, 'inaturalist.notPlaced');
  if (observationFor(sentOf(visit.detections.map(item => item.id)), visit.detections, speciesId))
    throw httpError(event, 409, 'errors.inaturalistAlreadySent');

  const key = `${visitId}:${speciesId}`;
  if (sending.has(key)) throw httpError(event, 409, 'errors.inaturalistAlreadySent');
  sending.add(key);
  try {
    const detection = visit.detections.find(item => item.id === group.coverId)!;
    const photos = await chosenPhotos(visitId, detection, chosen);
    if (!photos.length) throw httpError(event, 409, chosen ? 'inaturalist.photos.gone' : 'inaturalist.blocker.noImage');
    const wider: WiderTaxon | undefined =
      rank === 'species'
        ? undefined
        : (await widerTaxa(group.scientificName, requestLocale(event))).find(taxon => taxon.rank === rank);
    const taxonId = rank === 'species' ? await inaturalistTaxon(group.scientificName) : wider?.id;
    if (!taxonId) throw httpError(event, 409, 'errors.inaturalistTaxon', { species: group.scientificName });
    const passage = sound === true ? (await inaturalistSoundOffer(visitId, speciesId))?.passage : sound || undefined;
    const soundPath = passage ? await cutInaturalistSound(visitId, passage) : null;
    const heard = !!passage && heardWithin(visitId, speciesId, passage);

    const observationId = await createInaturalistObservation(
      observationBody({
        taxonId,
        scientificName: wider?.name ?? group.scientificName,
        observedAt: detection.startedAt,
        latitude,
        longitude,
        geoprivacy: account.geoprivacy,
        description: observationNote(translatorFor(event), {
          rank,
          note,
          sound: soundPath ? (heard ? 'heard' : 'unheard') : null,
        }),
      }),
      photos,
    );
    useDrizzle()
      .insert(inaturalistObservationTable)
      .values({
        observationId,
        detectionId: detection.id,
        speciesId,
        taxonRank: rank,
        taxonName: wider?.name ?? null,
        userId,
        sentAt: new Date(),
      })
      .run();

    const result: InaturalistSending = {
      sound: sound ? (soundPath ? await sendSound(observationId, soundPath) : 'failed') : null,
      refusedBy: await sendToProjects(observationId, projects),
    };
    removeInaturalistSounds(visitId);
    removeInaturalistPhotos(visitId);
    return result;
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 502, error.key, error.params);
    throw error;
  } finally {
    sending.delete(key);
  }
};

/**
 * Tells iNaturalist the species a bird already sent was corrected to, or settled as when only its genus or family was
 * told: an identification of the connected account, which takes the place of the one it was sent with. The observation,
 * and what others said of it, stay.
 */
export const identifyOnInaturalist = async (event: H3Event, visitId: number, speciesId: number) => {
  const visit = await loadVisit(event, visitId);
  const summary = toVisit(visit);
  const group = summary.species.find(item => item.id === speciesId);
  const row = observationFor(sentOf(visit.detections.map(item => item.id)), visit.detections, speciesId);
  if (!group?.scientificName || !row) throw httpError(event, 404, 'errors.visitNotFound');
  if (row.speciesId === speciesId && row.taxonRank === 'species') return;
  // As for sending: a person vouches for it.
  const blocker = inaturalistBlocker(summary, group);
  if (blocker) throw httpError(event, 409, `inaturalist.blocker.${blocker}`);
  try {
    const taxonId = await inaturalistTaxon(group.scientificName);
    if (!taxonId) throw httpError(event, 409, 'errors.inaturalistTaxon', { species: group.scientificName });
    await identifyInaturalistObservation(row.observationId, taxonId);
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 502, error.key, error.params);
    throw error;
  }
  useDrizzle()
    .update(inaturalistObservationTable)
    .set({ speciesId, taxonRank: 'species', taxonName: null })
    .where(eq(inaturalistObservationTable.id, row.id))
    .run();
};

/** Takes an observation of a visit back from iNaturalist. */
export const removeFromInaturalist = async (event: H3Event, visitId: number, speciesId: number) => {
  const visit = await loadVisit(event, visitId);
  const row = observationFor(sentOf(visit.detections.map(item => item.id)), visit.detections, speciesId);
  if (!row) return;
  try {
    await deleteInaturalistObservation(row.observationId);
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 502, error.key, error.params);
    throw error;
  }
  useDrizzle().delete(inaturalistObservationTable).where(eq(inaturalistObservationTable.id, row.id)).run();
};

/** Leeway for time zones and a clock that is not iNaturalist's: reading a deletion twice changes nothing. */
const SINCE_MARGIN = 2 * 24 * 60 * 60 * 1000;

/**
 * Forgets the observations deleted on iNaturalist itself, so that their birds can be sent again; gives how many. Only
 * what iNaturalist says it deleted counts: a failure, or an observation that does not answer, forgets nothing. Asked
 * since the oldest observation still kept here, every time, so that no deletion is missed after an outage.
 */
export const forgetDeletedObservations = async () => {
  const db = useDrizzle();
  const oldest = db
    .select({ sentAt: min(inaturalistObservationTable.sentAt) })
    .from(inaturalistObservationTable)
    .get()?.sentAt;
  if (!oldest || !inaturalistAccount().connected) return 0;

  const deleted = new Set(await deletedInaturalistObservations(new Date(oldest.getTime() - SINCE_MARGIN)));
  const gone = db
    .select({ id: inaturalistObservationTable.id, observationId: inaturalistObservationTable.observationId })
    .from(inaturalistObservationTable)
    .all()
    .filter(row => deleted.has(row.observationId));
  if (!gone.length) return 0;
  db.delete(inaturalistObservationTable)
    .where(
      inArray(
        inaturalistObservationTable.id,
        gone.map(row => row.id),
      ),
    )
    .run();
  return gone.length;
};
