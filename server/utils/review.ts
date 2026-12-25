import { and, count, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import { awaitsIdentification } from '../../shared/utils/visit';
import { detectionTable, speciesTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { MAX_ATTEMPTS } from './identification';
import { getSettings } from './settings';
import { nameColumn, subLabelName } from './species';
import { writeSubLabel } from './sub-label';
import { refreshVisit, regroupVisits, type Transaction } from './visits';

type Detection = typeof detectionTable.$inferSelect;

/**
 * What a species set by hand changes on a detection: the model's score only applies to the species it suggested. Who
 * set it is kept: a species confirmed by a person is what an export to an outside platform vouches for.
 */
const handSet = (detection: Detection, speciesId: number, now: Date, userId: string | null) => ({
  speciesId,
  speciesScore: detection.speciesId === speciesId ? detection.speciesScore : null,
  reviewedAt: now,
  reviewedBy: userId,
  // Not identified yet: the model will not come back over it.
  identifiedAt: detection.identifiedAt ?? now,
});

/**
 * After species set by hand: a bird that changed species may change visit, as when the model names it (a bird of the
 * species that left last may come back later). Visits merged or split by hand only follow (see `regroupVisits`).
 */
const placeReviewed = (tx: Transaction, visitId: number, changed: Detection[], speciesId: number) => {
  const moving = changed.filter(detection => detection.speciesId !== speciesId);
  if (!moving.length) return refreshVisit(tx, visitId);
  for (const { id } of moving) regroupVisits(tx, id);
};

/** The visit a detection is in now. */
const visitOf = (detectionId: string) =>
  useDrizzle()
    .select({ visitId: detectionTable.visitId })
    .from(detectionTable)
    .where(eq(detectionTable.id, detectionId))
    .get()?.visitId ?? null;

/** Is this detection one of the group `from` of its visit: the birds suggested as that species, or left unnamed? */
const inGroup = (detection: Detection, from: number | null) =>
  detection.speciesId === from &&
  (from !== null || !awaitsIdentification(detection, MAX_ATTEMPTS)) &&
  !detection.dismissedAt;

/**
 * Sets by hand the species of a visit's birds that the model suggested as `from` (unnamed birds for `null`): the same
 * species to confirm, another to correct. Birds already set by hand keep theirs, unless `all` of the species' birds
 * are asked for: a species that is settled, changed as a whole. Returns the visit the birds are in afterwards, which
 * may be a neighbor they joined.
 */
export const reviewVisit = async (
  visitId: number,
  from: number | null,
  speciesId: number,
  { all = false, userId = null }: { all?: boolean; userId?: string | null } = {},
) => {
  const db = useDrizzle();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  const visit = await db.query.visitTable.findFirst({ where: { id: visitId }, with: { detections: true } });
  if (!species || !visit) return false;

  const concerned = visit.detections.filter(detection => (all || !detection.reviewedAt) && inGroup(detection, from));
  if (!concerned.length) return false;

  const now = new Date();
  db.transaction(tx => {
    for (const detection of concerned)
      tx.update(detectionTable)
        .set(handSet(detection, speciesId, now, userId))
        .where(eq(detectionTable.id, detection.id))
        .run();
    placeReviewed(tx, visitId, concerned, speciesId);
  });

  const { frigateUrl } = getSettings();
  if (frigateUrl) {
    await Promise.all(concerned.map(({ id }) => writeSubLabel(frigateUrl, id, subLabelName(species), 1)));
  }
  // The visit may have merged with a neighbor: where its birds are now.
  return { visitId: visitOf(concerned[0]!.id) };
};

/** Sets one detection's species by hand. Returns the visit it is in. */
export const reviewDetection = async (detectionId: string, speciesId: number, userId: string | null = null) => {
  const db = useDrizzle();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  const detection = db.select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get();
  if (!species || !detection || detection.dismissedAt) return undefined;

  db.transaction(tx => {
    tx.update(detectionTable)
      .set(handSet(detection, speciesId, new Date(), userId))
      .where(eq(detectionTable.id, detectionId))
      .run();
    if (detection.visitId !== null) placeReviewed(tx, detection.visitId, [detection], speciesId);
  });

  const { frigateUrl } = getSettings();
  if (frigateUrl) await writeSubLabel(frigateUrl, detectionId, subLabelName(species), 1);
  return { visitId: visitOf(detectionId) };
};

/**
 * Takes back the confirmation of a visit's species: its birds confirmed by hand as the species the model suggested
 * for them go back to the model's word (to review again if it was not sure). Birds whose species was corrected keep
 * it: undoing a correction is choosing another species. Returns false when no bird of the species was confirmed.
 */
export const unconfirmSpecies = async (visitId: number, speciesId: number) => {
  const db = useDrizzle();
  const concerned = db
    .select()
    .from(detectionTable)
    .where(
      and(
        eq(detectionTable.visitId, visitId),
        eq(detectionTable.speciesId, speciesId),
        isNotNull(detectionTable.reviewedAt),
        // The model's score is only kept when its species was confirmed (see `handSet`).
        isNotNull(detectionTable.speciesScore),
        isNull(detectionTable.dismissedAt),
      ),
    )
    .all();
  if (!concerned.length) return false;

  db.transaction(tx => {
    tx.update(detectionTable)
      .set({ reviewedAt: null, reviewedBy: null })
      .where(
        inArray(
          detectionTable.id,
          concerned.map(({ id }) => id),
        ),
      )
      .run();
    refreshVisit(tx, visitId);
  });

  // Frigate shows the model's confidence again rather than a person's.
  const { frigateUrl } = getSettings();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  if (frigateUrl && species) {
    await Promise.all(
      concerned.map(({ id, speciesScore }) => writeSubLabel(frigateUrl, id, subLabelName(species), speciesScore!)),
    );
  }
  return true;
};

/**
 * Species to suggest in one gesture to correct a visit's birds suggested as `from` (unnamed for `null`): those the
 * model saw in them (its best guesses for each bird, with the best probability it gave them), then the most frequent
 * on the site in the last 30 days, without a score. `from` itself is not among them.
 */
export const suggestSpecies = async (
  visitId: number,
  from: number | null,
  limit = 4,
  locale: Locale = DEFAULT_LOCALE,
) => {
  const db = useDrizzle();
  const visit = await db.query.visitTable.findFirst({ where: { id: visitId }, with: { detections: true } });
  if (!visit) return undefined;

  const scores = new Map<number, number>();
  const keep = (speciesId: number, score: number) => scores.set(speciesId, Math.max(scores.get(speciesId) ?? 0, score));
  // The birds still to name; those of a settled species otherwise.
  const group = visit.detections.filter(item => inGroup(item, from));
  const open = group.filter(item => !item.reviewedAt);
  for (const detection of open.length ? open : group) {
    for (const alternative of detection.alternatives ?? []) keep(alternative.speciesId, alternative.score);
    if (detection.speciesId !== null) keep(detection.speciesId, detection.speciesScore ?? 0);
  }
  const fromDetections = [...scores].sort((a, b) => b[1] - a[1]).map(([speciesId]) => speciesId);

  const frequent = db
    .select({ speciesId: visitSpeciesTable.speciesId, total: count() })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(
      and(eq(visitTable.siteId, visit.siteId), gte(visitTable.startedAt, new Date(Date.now() - 30 * 24 * 3600_000))),
    )
    .groupBy(visitSpeciesTable.speciesId)
    .orderBy(desc(count()))
    .limit(limit * 2)
    .all()
    .map(row => row.speciesId);

  const ids = [...new Set([...fromDetections, ...frequent])].filter(id => id !== from).slice(0, limit);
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

/**
 * A picture of a species taken here, to compare a bird with: the image picked for the species, otherwise its best bird
 * among those that are certain (set by hand, or the model was sure), outside the visit being reviewed.
 */
export const referenceOf = (speciesId: number, exceptVisitId: number) => {
  const db = useDrizzle();
  const usable = and(eq(detectionTable.hasSnapshot, true), isNull(detectionTable.dismissedAt));
  const pinned = db
    .select({ id: detectionTable.id })
    .from(speciesTable)
    .innerJoin(detectionTable, eq(detectionTable.id, speciesTable.coverDetectionId))
    .where(and(eq(speciesTable.id, speciesId), usable))
    .get();
  if (pinned) return pinned.id;

  const best = db
    .select({ id: detectionTable.id })
    .from(detectionTable)
    .where(
      and(
        eq(detectionTable.speciesId, speciesId),
        usable,
        ne(detectionTable.visitId, exceptVisitId),
        or(isNotNull(detectionTable.reviewedAt), gte(detectionTable.speciesScore, getSettings().sureSpeciesScore)),
      ),
    )
    .orderBy(
      desc(sql`${detectionTable.reviewedAt} is not null`),
      desc(detectionTable.speciesScore),
      desc(detectionTable.score),
    )
    .get();
  return best?.id ?? null;
};
