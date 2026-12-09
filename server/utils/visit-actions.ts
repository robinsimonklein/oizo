import { and, eq, gte, inArray } from 'drizzle-orm';
import { detectionTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { refreshVisit } from './visits';

const latest = (...dates: (Date | null)[]) => {
  const times = dates.flatMap(date => date?.getTime() ?? []);
  return times.length ? new Date(Math.max(...times)) : null;
};

/** Marks a visit as favorite, or removes it. */
export const setFavorite = (visitId: number, favorite: boolean) =>
  useDrizzle()
    .update(visitTable)
    .set({ favoriteAt: favorite ? new Date() : null })
    .where(eq(visitTable.id, visitId))
    .returning()
    .get() !== undefined;

/**
 * "Not a bird": the visit disappears. Its detections stay in the database, flagged, so Frigate does not bring them
 * back.
 */
export const dismissVisit = (visitId: number) =>
  useDrizzle().transaction(tx => {
    const visit = tx.select().from(visitTable).where(eq(visitTable.id, visitId)).get();
    if (!visit) return false;

    tx.update(detectionTable)
      .set({ dismissedAt: new Date(), visitId: null })
      .where(eq(detectionTable.visitId, visitId))
      .run();
    tx.delete(visitTable).where(eq(visitTable.id, visitId)).run();
    return true;
  });

/** Merges two visits of the same site into the first. The result is no longer grouped automatically. */
export const mergeVisits = (visitId: number, otherId: number) =>
  useDrizzle().transaction(tx => {
    const visits = tx
      .select()
      .from(visitTable)
      .where(inArray(visitTable.id, [visitId, otherId]))
      .all();
    const target = visits.find(visit => visit.id === visitId);
    const other = visits.find(visit => visit.id === otherId);
    if (!target || !other || visitId === otherId || target.siteId !== other.siteId) return false;

    // A species set by hand takes precedence over the model's.
    const reviewed = target.reviewedAt ? target : other.reviewedAt ? other : undefined;
    tx.update(detectionTable).set({ visitId }).where(eq(detectionTable.visitId, otherId)).run();
    tx.delete(visitTable).where(eq(visitTable.id, otherId)).run();
    tx.update(visitTable)
      .set({
        lockedAt: new Date(),
        favoriteAt: latest(target.favoriteAt, other.favoriteAt),
        ...(reviewed && {
          speciesId: reviewed.speciesId,
          speciesScore: reviewed.speciesScore,
          reviewedAt: reviewed.reviewedAt,
        }),
      })
      .where(eq(visitTable.id, visitId))
      .run();
    refreshVisit(tx, visitId);
    return true;
  });

/**
 * Splits a visit before one of its detections: that one and the following ones form a new visit. Both are no
 * longer grouped automatically. Returns the new visit's identifier.
 */
export const splitVisit = (visitId: number, detectionId: string) =>
  useDrizzle().transaction(tx => {
    const visit = tx.select().from(visitTable).where(eq(visitTable.id, visitId)).get();
    const detection = tx.select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get();
    if (!visit || detection?.visitId !== visitId) return undefined;

    const after = and(eq(detectionTable.visitId, visitId), gte(detectionTable.startedAt, detection.startedAt));
    const moved = tx.select({ id: detectionTable.id }).from(detectionTable).where(after).all();
    const total = tx
      .select({ id: detectionTable.id })
      .from(detectionTable)
      .where(eq(detectionTable.visitId, visitId))
      .all().length;
    // Splitting before the first detection would leave nothing behind.
    if (moved.length === 0 || moved.length >= total) return undefined;

    const lockedAt = new Date();
    const created = tx
      .insert(visitTable)
      .values({ siteId: visit.siteId, startedAt: detection.startedAt, lockedAt, favoriteAt: visit.favoriteAt })
      .returning()
      .get();
    tx.update(detectionTable).set({ visitId: created.id }).where(after).run();
    tx.update(visitTable).set({ lockedAt }).where(eq(visitTable.id, visitId)).run();

    refreshVisit(tx, visitId);
    refreshVisit(tx, created.id);
    return created.id;
  });
