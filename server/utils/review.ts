import { and, count, desc, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import { detectionTable, speciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { sameBird } from './grouping';
import { getSettings } from './settings';
import { nameColumn, subLabelName } from './species';
import { writeSubLabel } from './sub-label';
import { regroupVisits } from './visits';

type Detection = typeof detectionTable.$inferSelect;

/** What a species set by hand changes on a detection: the model's score only applies to the species it suggested. */
const handSet = (detection: Detection, speciesId: number, now: Date) => ({
  speciesId,
  speciesScore: detection.speciesId === speciesId ? detection.speciesScore : null,
  reviewedAt: now,
  // Not identified yet: the model will not come back over it.
  identifiedAt: detection.identifiedAt ?? now,
});

/**
 * Sets a visit's species by hand: the same to confirm, another to correct. It only applies to the detections without
 * species or of the visit's species, and to the same bird tracked again by Frigate (see `sameBird`): a bird the model
 * took for another species may be one, present at the same time.
 */
export const reviewVisit = async (visitId: number, speciesId: number) => {
  const db = useDrizzle();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  const visit = await db.query.visitTable.findFirst({ where: { id: visitId }, with: { detections: true } });
  if (!species || !visit) return false;

  // The same bird tracked again by Frigate, which the model took for another species, is part of it too.
  const own = visit.detections.filter(detection => detection.speciesId === visit.speciesId);
  const { sureSpeciesScore } = getSettings();
  const concerned = visit.detections.filter(
    detection =>
      detection.speciesId === null ||
      detection.speciesId === visit.speciesId ||
      (!detection.reviewedAt &&
        visit.speciesId !== null &&
        sameBird(detection, own, visit.speciesId, sureSpeciesScore)),
  );
  const now = new Date();
  db.transaction(tx => {
    tx.update(visitTable)
      .set({
        speciesId,
        // The model's score only applies to the species it had suggested.
        speciesScore: visit.speciesId === speciesId ? visit.speciesScore : null,
        reviewedAt: now,
      })
      .where(eq(visitTable.id, visitId))
      .run();
    for (const detection of concerned)
      tx.update(detectionTable)
        .set(handSet(detection, speciesId, now))
        .where(eq(detectionTable.id, detection.id))
        .run();
    // A neighboring visit of the same species may join it, a bird of another species may leave it.
    if (visit.detections[0]) regroupVisits(tx, visit.detections[0].id);
  });

  const { frigateUrl } = getSettings();
  if (frigateUrl) {
    await Promise.all(concerned.map(({ id }) => writeSubLabel(frigateUrl, id, subLabelName(species), 1)));
  }
  return true;
};

/**
 * Sets one detection's species by hand, when several birds share a visit: it joins the visit of its species (or
 * opens one). Returns the visit it ends up in.
 */
export const reviewDetection = async (detectionId: string, speciesId: number) => {
  const db = useDrizzle();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  const detection = db.select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get();
  if (!species || !detection || detection.dismissedAt) return undefined;

  const visitId = db.transaction(tx => {
    tx.update(detectionTable)
      .set(handSet(detection, speciesId, new Date()))
      .where(eq(detectionTable.id, detectionId))
      .run();
    regroupVisits(tx, detectionId);
    return tx.select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get()?.visitId ?? null;
  });

  const { frigateUrl } = getSettings();
  if (frigateUrl) await writeSubLabel(frigateUrl, detectionId, subLabelName(species), 1);
  return { visitId };
};

/**
 * Species to suggest in one gesture to correct a visit: those the model saw in its detections (its best guesses for
 * each bird, with the best probability it gave them), then the most frequent on the site in the last 30 days, without
 * a score. The visit's current species is not among them.
 */
export const suggestSpecies = async (visitId: number, limit = 4, locale: Locale = DEFAULT_LOCALE) => {
  const db = useDrizzle();
  const visit = await db.query.visitTable.findFirst({ where: { id: visitId }, with: { detections: true } });
  if (!visit) return undefined;

  const scores = new Map<number, number>();
  const keep = (speciesId: number, score: number) => scores.set(speciesId, Math.max(scores.get(speciesId) ?? 0, score));
  for (const detection of visit.detections) {
    for (const alternative of detection.alternatives ?? []) keep(alternative.speciesId, alternative.score);
    if (detection.speciesId !== null) keep(detection.speciesId, detection.speciesScore ?? 0);
  }
  const fromDetections = [...scores].sort((a, b) => b[1] - a[1]).map(([speciesId]) => speciesId);

  const frequent = db
    .select({ speciesId: visitTable.speciesId, total: count() })
    .from(visitTable)
    .where(
      and(
        eq(visitTable.siteId, visit.siteId),
        isNotNull(visitTable.speciesId),
        gte(visitTable.startedAt, new Date(Date.now() - 30 * 24 * 3600_000)),
      ),
    )
    .groupBy(visitTable.speciesId)
    .orderBy(desc(count()))
    .limit(limit * 2)
    .all()
    .map(row => row.speciesId!);

  const ids = [...new Set([...fromDetections, ...frequent])].filter(id => id !== visit.speciesId).slice(0, limit);
  if (!ids.length) return [];

  const names = new Map(
    db
      .select({ id: speciesTable.id, name: nameColumn(locale) })
      .from(speciesTable)
      .where(inArray(speciesTable.id, ids))
      .all()
      .map(row => [row.id, row.name]),
  );
  return ids.flatMap(id => (names.has(id) ? [{ id, name: names.get(id)!, score: scores.get(id) || null }] : []));
};
