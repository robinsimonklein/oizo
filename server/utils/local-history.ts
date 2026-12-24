import { and, asc, eq, gte, isNotNull, isNull, max, or } from 'drizzle-orm';
import { learnFromVisits, type Candidate, type PastVisit } from '../../shared/utils/local-prior';
import { cameraTable, detectionTable, visitSoundTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';

/**
 * What a site's visits teach to identify its next birds (`shared/utils/local-prior.ts`). A species counts once per
 * visit, when it is certain there: set by hand, or the model was sure on the image alone. The stored scores are the
 * model's own, so the history never feeds on what it suggested itself. Each candidate carries what the sound heard of
 * it during the visit (`visitSound`), for the sound's weight to be learned.
 */
/**
 * What the sound heard of each candidate of a bird during its visit: the best score of its species among the visit's
 * windows (the listening keeps the best window of each candidate, however low). Nothing for a visit not listened to.
 */
export const visitSound = (siteId: number, listened: ReadonlySet<number>) => {
  const best = new Map<string, number>();
  for (const row of useDrizzle()
    .select({
      visitId: visitSoundTable.visitId,
      speciesId: visitSoundTable.speciesId,
      score: max(visitSoundTable.score),
    })
    .from(visitSoundTable)
    .innerJoin(visitTable, eq(visitTable.id, visitSoundTable.visitId))
    .where(eq(visitTable.siteId, siteId))
    .groupBy(visitSoundTable.visitId, visitSoundTable.speciesId)
    .all())
    best.set(`${row.visitId}:${row.speciesId}`, row.score ?? 0);
  return (visitId: number, candidates: Candidate[]): Candidate[] =>
    listened.has(visitId)
      ? candidates.map(item => ({ ...item, sound: best.get(`${visitId}:${item.speciesId}`) ?? 0 }))
      : candidates;
};

export const siteHistory = (siteId: number) => {
  const db = useDrizzle();
  const { sureSpeciesScore } = getSettings();

  const rows = db
    .select({ id: visitTable.id, soundModel: visitTable.soundModel })
    .from(visitTable)
    .where(eq(visitTable.siteId, siteId))
    .orderBy(asc(visitTable.startedAt), asc(visitTable.id))
    .all();
  const visits = new Map<number, PastVisit>(rows.map(({ id }) => [id, { seen: [], judged: [] }]));
  const sound = visitSound(siteId, new Set(rows.filter(row => row.soundModel !== null).map(row => row.id)));

  const seen = db
    .select({ visitId: visitSpeciesTable.visitId, speciesId: visitSpeciesTable.speciesId })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(
      and(
        eq(visitTable.siteId, siteId),
        or(eq(visitSpeciesTable.reviewed, true), gte(visitSpeciesTable.score, sureSpeciesScore)),
      ),
    )
    .all();
  for (const { visitId, speciesId } of seen) visits.get(visitId)?.seen.push(speciesId);

  const judged = db
    .select({
      visitId: detectionTable.visitId,
      speciesId: detectionTable.speciesId,
      candidates: detectionTable.alternatives,
    })
    .from(detectionTable)
    .innerJoin(cameraTable, eq(detectionTable.cameraId, cameraTable.id))
    .where(
      and(
        eq(cameraTable.siteId, siteId),
        isNotNull(detectionTable.reviewedAt),
        isNull(detectionTable.dismissedAt),
        isNotNull(detectionTable.speciesId),
      ),
    )
    .all();
  for (const { visitId, speciesId, candidates } of judged) {
    if (visitId === null || speciesId === null || !candidates?.length) continue;
    // Where the model was sure, the history has no say: nothing to learn from it.
    if (candidates.some(({ score }) => score >= sureSpeciesScore)) continue;
    visits.get(visitId)?.judged.push({ speciesId, candidates: sound(visitId, candidates) });
  }

  return learnFromVisits([...visits.values()]);
};
