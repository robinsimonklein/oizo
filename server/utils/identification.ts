import { readFile } from 'node:fs/promises';
import { and, asc, count, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import { consola } from 'consola';
import { cameraTable, detectionTable, speciesTable } from '../database/schema';
import { classifyBird } from './classifier';
import { detectionFrame, fetchBirdImage, type Frame } from './bird-image';
import { useDrizzle } from './drizzle';
import { frigateRefused } from './frigate';
import { detectionChanged } from './events';
import { siteHistory } from './local-history';
import { detectionImagePath } from './media-store';
import { getSettings } from './settings';
import { allowedSpecies } from './site-species';
import { seedSpecies, subLabelName } from './species';
import { writeSubLabel } from './sub-label';
import { regroupVisits } from './visits';
import { TranslatedError } from './i18n';
import { reportFailure } from './jobs';
import { isDue, PATIENCE, retryAt } from './retries';

const BATCH = 200;

const logger = consola.withTag('identify');

type Detection = typeof detectionTable.$inferSelect;
type Outcome =
  | { status: 'offline' }
  | { status: 'gone' }
  | { status: 'failed'; error: unknown }
  | { status: 'done'; match?: Match; alternatives: Match[]; frame: Frame | null };

type Match = { speciesId: number; score: number };

// Below this, a species is not worth offering as an alternative.
const MIN_ALTERNATIVE_SCORE = 0.03;

const copiedCrop = async (id: string) =>
  new Response(new Uint8Array(await readFile(detectionImagePath(id, 'crop.jpg')!)));

/**
 * Identifies one detection on its own bird's crop, and writes the species as a sub-label in Frigate. `offline` when
 * Frigate cannot be reached, `gone` when it no longer has the images. `historyOf` gives what a site's visits taught.
 */
const recognize = async (
  frigateUrl: string,
  detection: Detection,
  historyOf: (_siteId: number) => ReturnType<typeof siteHistory>,
): Promise<Outcome> => {
  const { minSpeciesScore, sureSpeciesScore } = getSettings();
  const db = useDrizzle();
  // Each bird is identified on its own box: with several birds on the same image, each gets its species.
  const frame = await detectionFrame(frigateUrl, detection);
  if (frame === undefined) return { status: 'offline' };
  // A photo taken from the recording is only here: Frigate has none of that bird.
  const response = await (
    detection.lastBox ? copiedCrop(detection.id) : fetchBirdImage(frigateUrl, detection, frame)
  ).catch((error: unknown) => error as Error);
  if (!response) return { status: 'offline' };
  if (response instanceof Error) return { status: 'failed', error: response };
  // A 404 is final: the image has exceeded Frigate's retention.
  if (response.status === 404) return { status: 'gone' };

  try {
    if (!response.ok) throw frigateRefused(response.status);
    const camera = db.select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get();
    const [best, ...others] = await classifyBird(
      Buffer.from(await response.arrayBuffer()),
      camera ? allowedSpecies(camera.siteId) : undefined,
    );
    // The model's best species, known in the reference, kept to offer them when reviewing.
    const known = (species: string | null) =>
      species === null ? undefined : db.select().from(speciesTable).where(eq(speciesTable.englishName, species)).get();
    const alternatives = [best!, ...others]
      .filter(({ score }) => score >= MIN_ALTERNATIVE_SCORE)
      .flatMap(({ species, score }) => {
        const row = known(species);
        return row ? [{ speciesId: row.id, score }] : [];
      });

    const { species, score } = best!;
    if (species === null || score < minSpeciesScore) return { status: 'done', alternatives, frame };

    const seen = known(species);
    if (!seen) throw new Error(`Species missing from the reference: ${species}`);
    // When the model hesitates, what the site already knows says which of its candidates to suggest. The score stays the
    // model's own: the bird is to review all the same.
    const hesitates = score < sureSpeciesScore && alternatives.length > 1;
    const match = (hesitates && camera && historyOf(camera.siteId).rank(alternatives)[0]) || {
      speciesId: seen.id,
      score,
    };
    const named =
      match.speciesId === seen.id
        ? seen
        : db.select().from(speciesTable).where(eq(speciesTable.id, match.speciesId)).get()!;
    await writeSubLabel(frigateUrl, detection.id, subLabelName(named), match.score);
    return { status: 'done', match, alternatives, frame };
  } catch (error) {
    return { status: 'failed', error };
  }
};

/** Stores a detection's species, unless set by hand meanwhile, then lets it change visit. */
const storeSpecies = (detectionId: string, match: Match | undefined, alternatives: Match[]) =>
  useDrizzle().transaction(tx => {
    tx.update(detectionTable)
      .set({
        identifiedAt: new Date(),
        speciesId: match?.speciesId ?? null,
        speciesScore: match?.score ?? null,
        alternatives,
      })
      // A species set by hand meanwhile takes precedence.
      .where(and(eq(detectionTable.id, detectionId), isNull(detectionTable.reviewedAt)))
      .run();
    // Once the species is known, the detection may change visit.
    regroupVisits(tx, detectionId);
  });

const seedIfEmpty = () => {
  // The reference data may have been missing at startup (database not up to date yet): without it, nothing would be recognized.
  if (!useDrizzle().select().from(speciesTable).limit(1).get()) seedSpecies();
};

// Finished detections without a species yet, that nobody named by hand.
const unidentified = and(
  isNull(detectionTable.identifiedAt),
  isNull(detectionTable.dismissedAt),
  isNotNull(detectionTable.endedAt),
  isNull(detectionTable.reviewedAt),
  eq(detectionTable.hasSnapshot, true),
);
/** Detections whose species is awaited: the identification queue, without those that keep failing. */
export const waitingForIdentification = and(unidentified, lt(detectionTable.identificationAttempts, PATIENCE));

/** How many detections wait to be identified. */
export const identificationQueue = () =>
  useDrizzle().select({ total: count() }).from(detectionTable).where(waitingForIdentification).get()?.total ?? 0;

/** Identifies finished detections that have not been yet, from their snapshot cropped on the bird. */
export const identifyPending = async (now = Date.now()) => {
  const { frigateUrl } = getSettings();
  if (!frigateUrl) return 0;

  const db = useDrizzle();
  seedIfEmpty();

  const pending = db
    .select()
    .from(detectionTable)
    .where(and(unidentified, isDue(detectionTable.identificationAttempts, detectionTable.identificationRetryAt, now)))
    .orderBy(asc(detectionTable.startedAt))
    .limit(BATCH)
    .all();

  // Read once per run, and only for the sites where the model hesitates.
  const histories = new Map<number, ReturnType<typeof siteHistory>>();
  const historyOf = (siteId: number) => {
    const history = histories.get(siteId) ?? siteHistory(siteId);
    histories.set(siteId, history);
    return history;
  };

  let done = 0;
  for (const detection of pending) {
    const fail = (error: unknown) => {
      const attempts = detection.identificationAttempts + 1;
      reportFailure(error);
      logger.warn(`Identification failed: ${error instanceof Error ? error.message : error}`);
      db.update(detectionTable)
        .set({ identificationAttempts: attempts, identificationRetryAt: retryAt(attempts, now) })
        .where(eq(detectionTable.id, detection.id))
        .run();
      // After its last attempt, the detection no longer waits for its species: its visit says so.
      detectionChanged(detection.id);
    };

    const outcome = await recognize(frigateUrl, detection, historyOf);
    // Frigate unreachable: we will resume on the next run, without counting an attempt.
    if (outcome.status === 'offline') {
      reportFailure(new TranslatedError('jobs.reason.noAnswer', { name: 'Frigate' }));
      break;
    }
    if (outcome.status === 'failed') {
      fail(outcome.error);
      continue;
    }

    try {
      if (outcome.status === 'done') storeSpecies(detection.id, outcome.match, outcome.alternatives);
      else storeSpecies(detection.id, undefined, []);
    } catch (error) {
      // Counted as an attempt: one detection that cannot be stored must not hold back the queue.
      fail(error);
      continue;
    }
    detectionChanged(detection.id);
    done++;
  }

  if (done) logger.info(`${done} detection(s) processed`);
  return done;
};
