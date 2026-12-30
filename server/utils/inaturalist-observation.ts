import { readFile } from 'node:fs/promises';
import { and, count, desc, eq, inArray, min } from 'drizzle-orm';
import type { H3Event } from 'nitro/h3';
import {
  inaturalistBlocker,
  type InaturalistExtras,
  type InaturalistProject,
  type InaturalistSending,
  type InaturalistSoundResult,
  type InaturalistVisit,
  inaturalistUrl,
  observationFor,
  type VisitObservation,
  observationBody,
} from '../../shared/utils/inaturalist';
import type { SentObservation } from '../../shared/utils/integrations';
import type { Locale } from '../../shared/utils/locale';
import { detectionTable, inaturalistObservationTable, speciesTable, visitTable } from '../database/schema';
import { fetchObservationPhotos, observationPhotos } from './bird-image';
import { useDrizzle } from './drizzle';
import { httpError, requestLocale, TranslatedError } from './i18n';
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
import { forgetCommunity } from './inaturalist-community';
import { cutInaturalistSound, inaturalistSoundClip, removeInaturalistSounds } from './inaturalist-sound';
import { detectionImagePath, fileExists } from './media-store';
import { getSettings } from './settings';
import { nameColumn } from './species';
import { toVisit, visitWith } from './visit';

// Sending a species of a visit to iNaturalist. Always asked by a person, one species at a time, and only once that
// species is settled (sure, or set by hand): iNaturalist does not take what a machine posts by itself.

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
  return sentOf(detectionIds).map(({ observationId, detectionId, speciesId, sentAt, projects }) => ({
    observationId,
    detectionId,
    speciesId,
    name: names.get(speciesId) ?? '',
    url: inaturalistUrl(observationId),
    sentAt: sentAt.toISOString(),
    projects,
  }));
};

/** The observations sent of a species' birds, as they are named here now, on a site or on all; the latest first. */
export const speciesObservations = (speciesId: number, siteId?: number) =>
  useDrizzle()
    .select({ observationId: inaturalistObservationTable.observationId })
    .from(inaturalistObservationTable)
    .innerJoin(detectionTable, eq(detectionTable.id, inaturalistObservationTable.detectionId))
    .innerJoin(visitTable, eq(visitTable.id, detectionTable.visitId))
    .where(
      and(eq(detectionTable.speciesId, speciesId), siteId === undefined ? undefined : eq(visitTable.siteId, siteId)),
    )
    .orderBy(desc(detectionTable.startedAt))
    .all()
    .map(row => row.observationId);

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
      name: nameColumn(locale),
    })
    .from(inaturalistObservationTable)
    .innerJoin(speciesTable, eq(speciesTable.id, inaturalistObservationTable.speciesId))
    .orderBy(desc(inaturalistObservationTable.sentAt))
    .limit(LATEST)
    .all();
  return {
    total: db.select({ total: count() }).from(inaturalistObservationTable).get()?.total ?? 0,
    latest: latest.map(({ sentAt, ...row }) => ({
      ...row,
      url: inaturalistUrl(row.observationId),
      sentAt: sentAt.toISOString(),
    })),
  };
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
      const blocker = inaturalistBlocker(summary, group);
      return {
        id: group.id,
        name: group.name ?? '',
        scientificName: group.scientificName ?? '',
        coverId: group.coverId,
        coverBox: group.coverBox,
        blocker,
        // Offered only for what can still be sent.
        sound: row || blocker ? null : inaturalistSoundClip(id, group.id),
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

type DetectionRow = Awaited<ReturnType<typeof loadVisit>>['detections'][number];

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

// A species being sent: a second request for it must not create a second observation.
const sending = new Set<string>();

/** Adds the passage cut for an observation just sent. Its failure leaves the observation without it. */
const sendSound = async (observationId: number, visitId: number, path: string): Promise<InaturalistSoundResult> => {
  try {
    await addInaturalistSound(observationId, new Uint8Array(await readFile(path)));
    removeInaturalistSounds(visitId);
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
 * Sends a species of a visit to iNaturalist, as the connected account: with the passage where the sound model heard it
 * when `sound` (and it did), and into `projects`. Both are added once the observation stands on its photo, the projects
 * last since their rules may ask for a sound: when one fails, the observation stays and the answer says what is missing.
 */
export const sendToInaturalist = async (
  event: H3Event,
  visitId: number,
  speciesId: number,
  userId: string,
  { sound = false, projects = [] }: InaturalistExtras = {},
): Promise<InaturalistSending> => {
  const account = inaturalistAccount();
  if (!account.connected) throw httpError(event, 409, 'errors.inaturalistNotConnected');

  const visit = await loadVisit(event, visitId);
  const summary = toVisit(visit);
  const group = summary.species.find(item => item.id === speciesId);
  if (!group?.scientificName) throw httpError(event, 404, 'errors.visitNotFound');
  const blocker = inaturalistBlocker(summary, group);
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
    const photos = await photosOf(detection);
    if (!photos) throw httpError(event, 409, 'inaturalist.blocker.noImage');
    const taxonId = await inaturalistTaxon(group.scientificName);
    if (!taxonId) throw httpError(event, 409, 'errors.inaturalistTaxon', { species: group.scientificName });
    const clip = sound ? inaturalistSoundClip(visitId, speciesId) : null;
    const soundPath = clip && (await cutInaturalistSound(visitId, clip));

    const observationId = await createInaturalistObservation(
      observationBody({
        taxonId,
        scientificName: group.scientificName,
        observedAt: detection.startedAt,
        latitude,
        longitude,
        geoprivacy: account.geoprivacy,
        withSound: !!soundPath,
      }),
      photos,
    );
    useDrizzle()
      .insert(inaturalistObservationTable)
      .values({ observationId, detectionId: detection.id, speciesId, userId, sentAt: new Date() })
      .run();

    return {
      sound: clip && (soundPath ? await sendSound(observationId, visitId, soundPath) : 'failed'),
      refusedBy: await sendToProjects(observationId, projects),
    };
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 502, error.key, error.params);
    throw error;
  } finally {
    sending.delete(key);
  }
};

/**
 * Tells iNaturalist the species a bird already sent was corrected to: an identification of the connected account, which
 * takes the place of the one it was sent with. The observation, and what others said of it, stay.
 */
export const identifyOnInaturalist = async (event: H3Event, visitId: number, speciesId: number) => {
  const visit = await loadVisit(event, visitId);
  const summary = toVisit(visit);
  const group = summary.species.find(item => item.id === speciesId);
  const row = observationFor(sentOf(visit.detections.map(item => item.id)), visit.detections, speciesId);
  if (!group?.scientificName || !row) throw httpError(event, 404, 'errors.visitNotFound');
  if (row.speciesId === speciesId) return;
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
    .set({ speciesId })
    .where(eq(inaturalistObservationTable.id, row.id))
    .run();
  forgetCommunity(row.observationId);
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
  for (const { observationId } of gone) forgetCommunity(observationId);
  return gone.length;
};
