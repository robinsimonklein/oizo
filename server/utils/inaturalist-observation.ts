import { readFile } from 'node:fs/promises';
import { count, desc, eq, inArray } from 'drizzle-orm';
import type { H3Event } from 'nitro/h3';
import {
  inaturalistBlocker,
  type InaturalistExtras,
  type InaturalistProject,
  type InaturalistSending,
  type InaturalistSoundResult,
  type InaturalistVisit,
  inaturalistUrl,
  type VisitObservation,
  observationBody,
} from '../../shared/utils/inaturalist';
import type { SentObservation } from '../../shared/utils/integrations';
import type { Locale } from '../../shared/utils/locale';
import { inaturalistObservationTable, speciesTable } from '../database/schema';
import { cropToBox } from './crop';
import { fetchBirdImage } from './bird-image';
import { useDrizzle } from './drizzle';
import { httpError, requestLocale, TranslatedError } from './i18n';
import {
  addInaturalistSound,
  addToInaturalistProject,
  createInaturalistObservation,
  deleteInaturalistObservation,
  inaturalistAccount,
  inaturalistTaxon,
} from './integrations/inaturalist';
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
  if (!detectionIds.length) return [];
  return useDrizzle()
    .select({
      observationId: inaturalistObservationTable.observationId,
      sentAt: inaturalistObservationTable.sentAt,
      name: nameColumn(locale),
      projects: inaturalistObservationTable.projects,
    })
    .from(inaturalistObservationTable)
    .innerJoin(speciesTable, eq(speciesTable.id, inaturalistObservationTable.speciesId))
    .where(inArray(inaturalistObservationTable.detectionId, detectionIds))
    .orderBy(inaturalistObservationTable.sentAt)
    .all()
    .map(({ sentAt, ...row }) => ({ ...row, url: inaturalistUrl(row.observationId), sentAt: sentAt.toISOString() }));
};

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

/**
 * The observation already sent for a species of a visit: one sent as that species, or of a bird that is that species
 * now. A bird corrected after it was sent is still the same bird, so neither its old species nor its new one can be
 * sent again (the observation is then corrected on iNaturalist, or removed from here first).
 */
const sentFor = (
  sent: ReturnType<typeof sentOf>,
  detections: { id: string; speciesId: number | null }[],
  speciesId: number,
) =>
  sent.find(
    row =>
      row.speciesId === speciesId ||
      detections.some(detection => detection.id === row.detectionId && detection.speciesId === speciesId),
  );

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
      const row = sentFor(sent, visit.detections, group.id);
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
 * The photo of an observation: the detection's bird, cut from the best frame Frigate has, at its full size; otherwise
 * the snapshot copied into the application, cropped on the bird when its box is known.
 */
const observationPhoto = async (detection: DetectionRow) => {
  const { frigateUrl } = getSettings();
  if (frigateUrl && detection.box) {
    const frame = { box: detection.box, snapshotAt: detection.snapshotAt };
    const response = await fetchBirdImage(frigateUrl, detection, frame).catch(() => null);
    if (response?.ok) return new Uint8Array(await response.arrayBuffer());
  }
  const path = detectionImagePath(detection.id, 'snapshot.jpg');
  if (!fileExists(path)) return null;
  const snapshot = await readFile(path!);
  return new Uint8Array(detection.box ? await cropToBox(snapshot, detection.box) : snapshot);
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
  if (sentFor(sentOf(visit.detections.map(item => item.id)), visit.detections, speciesId))
    throw httpError(event, 409, 'errors.inaturalistAlreadySent');

  const key = `${visitId}:${speciesId}`;
  if (sending.has(key)) throw httpError(event, 409, 'errors.inaturalistAlreadySent');
  sending.add(key);
  try {
    const detection = visit.detections.find(item => item.id === group.coverId)!;
    const photo = await observationPhoto(detection);
    if (!photo) throw httpError(event, 409, 'inaturalist.blocker.noImage');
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
      photo,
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

/** Takes an observation of a visit back from iNaturalist. */
export const removeFromInaturalist = async (event: H3Event, visitId: number, speciesId: number) => {
  const visit = await loadVisit(event, visitId);
  const row = sentFor(sentOf(visit.detections.map(item => item.id)), visit.detections, speciesId);
  if (!row) return;
  try {
    await deleteInaturalistObservation(row.observationId);
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 502, error.key, error.params);
    throw error;
  }
  useDrizzle().delete(inaturalistObservationTable).where(eq(inaturalistObservationTable.id, row.id)).run();
};
