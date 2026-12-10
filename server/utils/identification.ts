import { and, asc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { consola } from 'consola';
import { cameraTable, detectionTable, speciesTable } from '../database/schema';
import species from '../database/species.json';
import { classifyBird } from './classifier';
import { detectionBox, fetchBirdImage } from './crop';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { allowedClasses } from './site-species';
import { seedSpecies, subLabelName } from './species';
import { writeSubLabel } from './sub-label';
import { regroupVisits } from './visits';

export const MAX_ATTEMPTS = 3;
const BATCH = 200;

const logger = consola.withTag('identify');

/** Identifies finished detections that have not been yet, from their snapshot cropped on the bird. */
export const identifyPending = async () => {
  const { frigateUrl, minSpeciesScore } = getSettings();
  if (!frigateUrl) return 0;

  const db = useDrizzle();
  // The reference data may have been missing at startup (database not up to date yet): without it, nothing would be recognized.
  if (!db.select().from(speciesTable).limit(1).get()) seedSpecies();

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

    // Each bird is identified on its own box: with several birds on the same image, each gets its species.
    const box = await detectionBox(frigateUrl, detection);
    // Frigate unreachable: we will resume on the next run, without counting an attempt.
    if (box === undefined) break;
    const response = await fetchBirdImage(frigateUrl, detection.id, box).catch((error: unknown) => error as Error);
    if (!response) break;
    if (response instanceof Error) {
      fail(response);
      continue;
    }

    let match: { speciesId: number; score: number } | undefined;
    // A 404 is final: the image has exceeded Frigate's retention.
    if (response.status !== 404) {
      try {
        if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
        const camera = db.select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get();
        const { index, score } = await classifyBird(
          Buffer.from(await response.arrayBuffer()),
          camera ? allowedClasses(camera.siteId) : undefined,
        );
        const label = species[index];
        if (label?.fr && score >= minSpeciesScore) {
          const known = db.select().from(speciesTable).where(eq(speciesTable.englishName, label.en)).get();
          if (!known) throw new Error(`Species missing from the reference: ${label.en}`);
          match = { speciesId: known.id, score };
          await writeSubLabel(frigateUrl, detection.id, subLabelName(known), score);
        }
      } catch (error) {
        fail(error);
        continue;
      }
    }

    try {
      db.transaction(tx => {
        tx.update(detectionTable)
          .set({ identifiedAt: new Date(), speciesId: match?.speciesId ?? null, speciesScore: match?.score ?? null })
          // A species set by hand meanwhile takes precedence.
          .where(and(eq(detectionTable.id, detection.id), isNull(detectionTable.reviewedAt)))
          .run();
        // Once the species is known, the detection may change visit.
        regroupVisits(tx, detection.id);
      });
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
