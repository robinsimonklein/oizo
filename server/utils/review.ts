import { and, count, desc, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import { speciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { nameColumn, subLabelName } from './species';
import { writeSubLabel } from './sub-label';
import { regroupVisits } from './visits';

/** Sets a visit's species by hand: the same to confirm, another to correct. */
export const reviewVisit = async (visitId: number, speciesId: number) => {
  const db = useDrizzle();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  const visit = await db.query.visitTable.findFirst({ where: { id: visitId }, with: { detections: true } });
  if (!species || !visit) return false;

  db.transaction(tx => {
    tx.update(visitTable)
      .set({
        speciesId,
        // The model's score only applies to the species it had suggested.
        speciesScore: visit.speciesId === speciesId ? visit.speciesScore : null,
        reviewedAt: new Date(),
      })
      .where(eq(visitTable.id, visitId))
      .run();
    // A neighboring visit of the same species may join it.
    if (visit.detections[0]) regroupVisits(tx, visit.detections[0].id);
  });

  const { frigateUrl } = getSettings();
  if (frigateUrl) {
    await Promise.all(visit.detections.map(({ id }) => writeSubLabel(frigateUrl, id, subLabelName(species), 1)));
  }
  return true;
};

/**
 * Species to suggest in one gesture to correct a visit: those the model saw in its detections, then the
 * most frequent on the site in the last 30 days. The visit's current species is not among them.
 */
export const suggestSpecies = async (visitId: number, limit = 4, locale: Locale = DEFAULT_LOCALE) => {
  const db = useDrizzle();
  const visit = await db.query.visitTable.findFirst({ where: { id: visitId }, with: { detections: true } });
  if (!visit) return undefined;

  const fromDetections = visit.detections
    .filter(detection => detection.speciesId !== null)
    .sort((a, b) => (b.speciesScore ?? 0) - (a.speciesScore ?? 0))
    .map(detection => detection.speciesId!);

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
  return ids.flatMap(id => (names.has(id) ? [{ id, name: names.get(id)! }] : []));
};
