import { and, eq, gte, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { cameraTable, detectionTable, visitSpeciesTable, visitTable } from '../database/schema';
import type { useDrizzle } from './drizzle';
import { endOf, groupSightings, MAX_OPEN, presencesOf } from './grouping';
import { getSettings } from './settings';

type Transaction = Parameters<Parameters<ReturnType<typeof useDrizzle>['transaction']>[0]>[0];
type DetectionRow = typeof detectionTable.$inferSelect;

// SQLite binds at most 32,766 parameters per statement: long lists go in slices.
const CHUNK = 500;
const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, index) =>
    items.slice(index * CHUNK, (index + 1) * CHUNK),
  );
const earliest = (values: number[], initial: number) =>
  values.reduce((min, value) => (value < min ? value : min), initial);
const latest = (values: number[], initial: number) =>
  values.reduce((max, value) => (value > max ? value : max), initial);

// The period of continuous presence around a detection: nothing outside it is within the gap. It is therefore all
// that a change to this detection can move.
const presenceAround = (tx: Transaction, cameraIds: number[], detection: DetectionRow, gap: number) => {
  let start = detection.startedAt.getTime();
  let end = endOf(detection);

  for (;;) {
    const found = tx
      .select()
      .from(detectionTable)
      .where(
        and(
          inArray(detectionTable.cameraId, cameraIds),
          isNull(detectionTable.dismissedAt),
          lte(detectionTable.startedAt, new Date(end + gap)),
          or(
            gte(detectionTable.endedAt, new Date(start - gap)),
            and(isNull(detectionTable.endedAt), gte(detectionTable.startedAt, new Date(start - MAX_OPEN))),
          ),
        ),
      )
      .all();

    const nextStart = earliest(
      found.map(item => item.startedAt.getTime()),
      start,
    );
    const nextEnd = latest(
      found.map(item => endOf(item)),
      end,
    );
    if (nextStart === start && nextEnd === end) return found;
    [start, end] = [nextStart, nextEnd];
  }
};

/** Recomputes the visits affected by a new, finished or identified detection. */
export const regroupVisits = (tx: Transaction, detectionId: string) => {
  const detection = tx.select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get();
  // "Not a bird": outside any visit.
  if (!detection || detection.dismissedAt) return;

  // A visit merged or split by hand keeps its detections: only its times and species follow.
  if (detection.visitId !== null) {
    const visit = tx.select().from(visitTable).where(eq(visitTable.id, detection.visitId)).get();
    if (visit?.lockedAt) return refreshVisit(tx, visit.id);
  }

  const camera = tx.select().from(cameraTable).where(eq(cameraTable.id, detection.cameraId)).get()!;
  const cameraIds = tx
    .select({ id: cameraTable.id })
    .from(cameraTable)
    .where(eq(cameraTable.siteId, camera.siteId))
    .all()
    .map(({ id }) => id);

  const { visitGapSeconds } = getSettings();
  const around = presenceAround(tx, cameraIds, detection, visitGapSeconds * 1000);
  const known = new Map(
    chunks([...new Set(around.flatMap(item => item.visitId ?? []))])
      .flatMap(ids => tx.select().from(visitTable).where(inArray(visitTable.id, ids)).all())
      .map(visit => [visit.id, visit]),
  );
  // Locked visits stay as they are.
  const found = around.filter(item => item.visitId === null || !known.get(item.visitId)?.lockedAt);
  const previous = new Set(found.flatMap(item => item.visitId ?? []));
  const kept = new Set<number>();

  // The largest groups choose first: a visit keeps its identifier (hence its address).
  const groups = groupSightings(found, visitGapSeconds * 1000).sort((a, b) => b.length - a.length);
  for (const group of groups) {
    const counts = new Map<number, number>();
    for (const { visitId } of group) {
      if (visitId === null || kept.has(visitId)) continue;
      counts.set(visitId, (counts.get(visitId) ?? 0) + 1);
    }

    // A favorite stays one when its visit changes shape.
    const favorites = group.flatMap(item => known.get(item.visitId ?? -1)?.favoriteAt?.getTime() ?? []);
    const values = {
      siteId: camera.siteId,
      favoriteAt: favorites.length ? new Date(latest(favorites, -Infinity)) : null,
      ...timesOf(group),
    };

    let visitId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (visitId === undefined) visitId = tx.insert(visitTable).values(values).returning().get().id;
    else tx.update(visitTable).set(values).where(eq(visitTable.id, visitId)).run();
    kept.add(visitId);

    for (const ids of chunks(group.map(item => item.id)))
      tx.update(detectionTable).set({ visitId }).where(inArray(detectionTable.id, ids)).run();
    writeSpecies(tx, visitId, group);
  }

  // Visits emptied of their detections disappear.
  const emptied = [...previous].filter(id => !kept.has(id));
  for (const ids of chunks(emptied)) tx.delete(visitTable).where(inArray(visitTable.id, ids)).run();
};

/** A visit's start and end from its detections: no end while one of them is still being tracked. */
const timesOf = (detections: DetectionRow[]) => ({
  startedAt: new Date(
    earliest(
      detections.map(item => item.startedAt.getTime()),
      Infinity,
    ),
  ),
  endedAt: detections.some(item => !item.endedAt)
    ? null
    : new Date(
        latest(
          detections.map(item => endOf(item)),
          -Infinity,
        ),
      ),
});

/** Writes the species seen during a visit, from its detections. */
const writeSpecies = (tx: Transaction, visitId: number, detections: DetectionRow[]) => {
  tx.delete(visitSpeciesTable).where(eq(visitSpeciesTable.visitId, visitId)).run();
  const rows = presencesOf(detections).map(presence => ({ visitId, ...presence }));
  for (const slice of chunks(rows)) tx.insert(visitSpeciesTable).values(slice).run();
};

/** Recomputes a visit's times and species from its detections. Empty, it disappears. */
export const refreshVisit = (tx: Transaction, visitId: number) => {
  const visit = tx.select().from(visitTable).where(eq(visitTable.id, visitId)).get();
  if (!visit) return;

  const detections = tx
    .select()
    .from(detectionTable)
    .where(and(eq(detectionTable.visitId, visitId), isNull(detectionTable.dismissedAt)))
    .all();
  if (!detections.length) {
    tx.update(detectionTable).set({ visitId: null }).where(eq(detectionTable.visitId, visitId)).run();
    tx.delete(visitTable).where(eq(visitTable.id, visitId)).run();
    return;
  }

  tx.update(visitTable).set(timesOf(detections)).where(eq(visitTable.id, visitId)).run();
  writeSpecies(tx, visitId, detections);
};

/**
 * Regroups every detection of every site, oldest first: after a change of what a visit is. Visits merged or split by
 * hand keep their detections, and only have their species recomputed.
 */
export const regroupAllVisits = (tx: Transaction) => {
  for (const { id } of tx.select({ id: visitTable.id }).from(visitTable).where(isNotNull(visitTable.lockedAt)).all())
    refreshVisit(tx, id);

  const { visitGapSeconds } = getSettings();
  const gap = visitGapSeconds * 1000;
  let end = -Infinity;
  for (const detection of tx
    .select()
    .from(detectionTable)
    .where(isNull(detectionTable.dismissedAt))
    .orderBy(detectionTable.cameraId, detectionTable.startedAt)
    .all()) {
    // One regrouping covers the whole presence around a detection: the next ones within it have nothing to change.
    if (detection.startedAt.getTime() - end > gap) regroupVisits(tx, detection.id);
    end = Math.max(end, endOf(detection));
  }
};
