import { and, asc, eq, gte, isNotNull, isNull, or } from 'drizzle-orm';
import { learnFromVisits, type PastVisit } from '../../shared/utils/local-prior';
import { cameraTable, detectionTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';

/**
 * What a site's visits teach to identify its next birds (`shared/utils/local-prior.ts`). A species counts once per
 * visit, when it is certain there: set by hand, or the model was sure on the image alone. The stored scores are the
 * model's own, so the history never feeds on what it suggested itself.
 */
export const siteHistory = (siteId: number) => {
  const db = useDrizzle();
  const { sureSpeciesScore } = getSettings();

  const visits = new Map<number, PastVisit>(
    db
      .select({ id: visitTable.id })
      .from(visitTable)
      .where(eq(visitTable.siteId, siteId))
      .orderBy(asc(visitTable.startedAt), asc(visitTable.id))
      .all()
      .map(({ id }) => [id, { seen: [], judged: [] }]),
  );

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
    visits.get(visitId)?.judged.push({ speciesId, candidates });
  }

  return learnFromVisits([...visits.values()]);
};
