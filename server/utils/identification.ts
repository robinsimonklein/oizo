import { and, asc, count, eq, gte, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { consola } from 'consola';
import { cameraTable, detectionTable, speciesTable } from '../database/schema';
import species from '../database/species.json';
import { classifyBird } from './classifier';
import { detectionFrame, extraViews, fetchBirdImage, type Frame } from './crop';
import { recopyCrop } from './media-copy';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { allowedClasses } from './site-species';
import { seedSpecies, subLabelName } from './species';
import { writeSubLabel } from './sub-label';
import { regroupVisits } from './visits';

export const MAX_ATTEMPTS = 3;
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

/**
 * Identifies one detection on its own bird's crop (from its snapshot, and from the recording at other moments of its
 * track when Frigate has them), and writes the species as a sub-label in Frigate. `offline` when
 * Frigate cannot be reached, `gone` when it no longer has the images.
 */
const recognize = async (frigateUrl: string, detection: Detection, minSpeciesScore: number): Promise<Outcome> => {
  const db = useDrizzle();
  // Each bird is identified on its own box: with several birds on the same image, each gets its species.
  const frame = await detectionFrame(frigateUrl, detection);
  if (frame === undefined) return { status: 'offline' };
  const response = await fetchBirdImage(frigateUrl, detection, frame).catch((error: unknown) => error as Error);
  if (!response) return { status: 'offline' };
  if (response instanceof Error) return { status: 'failed', error: response };
  // A 404 is final: the image has exceeded Frigate's retention.
  if (response.status === 404) return { status: 'gone' };

  try {
    if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
    const camera = db.select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get();
    // The snapshot, then the bird at other moments of its detection: the probabilities are averaged over them.
    const images = [Buffer.from(await response.arrayBuffer()), ...(await extraViews(frigateUrl, detection, frame))];
    const [best, ...others] = await classifyBird(images, camera ? allowedClasses(camera.siteId) : undefined);
    // The model's best species, known in the reference, kept to offer them when reviewing.
    const known = (index: number) => {
      const label = species[index];
      return label?.fr ? db.select().from(speciesTable).where(eq(speciesTable.englishName, label.en)).get() : undefined;
    };
    const alternatives = [best!, ...others]
      .filter(({ score }) => score >= MIN_ALTERNATIVE_SCORE)
      .flatMap(({ index, score }) => {
        const row = known(index);
        return row ? [{ speciesId: row.id, score }] : [];
      });

    const { index, score } = best!;
    const label = species[index];
    if (!label?.fr || score < minSpeciesScore) return { status: 'done', alternatives, frame };

    const match = known(index);
    if (!match) throw new Error(`Species missing from the reference: ${label.en}`);
    await writeSubLabel(frigateUrl, detection.id, subLabelName(match), score);
    return { status: 'done', match: { speciesId: match.id, score }, alternatives, frame };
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

/** Identifies finished detections that have not been yet, from their snapshot cropped on the bird. */
export const identifyPending = async () => {
  const { frigateUrl, minSpeciesScore } = getSettings();
  if (!frigateUrl) return 0;

  const db = useDrizzle();
  seedIfEmpty();

  const pending = db
    .select()
    .from(detectionTable)
    .where(
      and(
        isNull(detectionTable.identifiedAt),
        isNull(detectionTable.dismissedAt),
        isNotNull(detectionTable.endedAt),
        eq(detectionTable.hasSnapshot, true),
        lt(detectionTable.identificationAttempts, MAX_ATTEMPTS),
      ),
    )
    .orderBy(asc(detectionTable.startedAt))
    .limit(BATCH)
    .all();

  let done = 0;
  for (const detection of pending) {
    const fail = (error: unknown) => {
      logger.warn(`Identification failed: ${error instanceof Error ? error.message : error}`);
      db.update(detectionTable)
        .set({ identificationAttempts: sql`${detectionTable.identificationAttempts} + 1` })
        .where(eq(detectionTable.id, detection.id))
        .run();
    };

    const outcome = await recognize(frigateUrl, detection, minSpeciesScore);
    // Frigate unreachable: we will resume on the next run, without counting an attempt.
    if (outcome.status === 'offline') break;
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
    done++;
  }

  if (done) logger.info(`${done} detection(s) processed`);
  return done;
};

/** Detections that can be identified again: finished, with an image, and whose species nobody set by hand. */
const reidentifiable = (since: Date) =>
  and(
    gte(detectionTable.startedAt, since),
    isNull(detectionTable.dismissedAt),
    isNull(detectionTable.reviewedAt),
    isNotNull(detectionTable.endedAt),
    isNotNull(detectionTable.identifiedAt),
    eq(detectionTable.hasSnapshot, true),
  );

/** How many detections since that date a re-identification would go over. */
export const countReidentifiable = (since: Date) =>
  useDrizzle().select({ total: count() }).from(detectionTable).where(reidentifiable(since)).get()?.total ?? 0;

let reidentifying: Promise<number> | undefined;
/** Whether a re-identification is running. */
export const isReidentifying = () => reidentifying !== undefined;

/**
 * Identifies again, each on its own bird's crop, detections since a date that were identified before it existed
 * (on Frigate's wider crop), as long as Frigate still has their images: a detection it no longer has keeps its
 * species. Visits are regrouped, and the copied crop (`crop.jpg`) is made again. Runs once at a time; returns the
 * number of detections identified again.
 */
export const reidentifySince = (since: Date) => {
  reidentifying ??= (async () => {
    const { frigateUrl, minSpeciesScore } = getSettings();
    if (!frigateUrl) return 0;
    seedIfEmpty();

    const candidates = useDrizzle()
      .select()
      .from(detectionTable)
      .where(reidentifiable(since))
      .orderBy(asc(detectionTable.startedAt))
      .all();
    let done = 0;
    for (const detection of candidates) {
      const outcome = await recognize(frigateUrl, detection, minSpeciesScore);
      if (outcome.status === 'offline') break;
      if (outcome.status !== 'done') continue;

      try {
        storeSpecies(detection.id, outcome.match, outcome.alternatives);
        await recopyCrop(frigateUrl, detection, outcome.frame);
        done++;
      } catch (error) {
        logger.warn(`Re-identification failed (${detection.id}): ${error instanceof Error ? error.message : error}`);
      }
    }
    logger.info(`${done} detection(s) identified again`);
    return done;
  })().finally(() => (reidentifying = undefined));
  return reidentifying;
};
