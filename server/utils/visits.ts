import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { cameraTable, detectionTable, visitTable } from '../database/schema';
import type { useDrizzle } from './drizzle';
import { endOf, groupSightings, MAX_OPEN, speciesOf } from './grouping';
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

// The period of continuous presence around a detection: nothing outside it is within a minute, whatever the
// species. It is therefore all that a change to this detection can move.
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

  const { sureSpeciesScore, visitGapSeconds } = getSettings();
  const around = presenceAround(tx, cameraIds, detection, visitGapSeconds * 1000);
  const known = new Map(
    chunks([...new Set(around.flatMap(item => item.visitId ?? []))])
      .flatMap(ids => tx.select().from(visitTable).where(inArray(visitTable.id, ids)).all())
      .map(visit => [visit.id, visit]),
  );
  // Locked visits stay as they are.
  const found = around.filter(item => item.visitId === null || !known.get(item.visitId)?.lockedAt);
  const previous = new Set(found.flatMap(item => item.visitId ?? []));
  const reviewed = new Map([...known].filter(([, visit]) => visit.reviewedAt && !visit.lockedAt));
  // Detections present when the visit was reviewed carry the chosen species, as a certainty. Those that arrived
  // since keep the model's opinion: another species may always show up.
  const covered = new Set<string>();
  const detections = found.map(item => {
    const visit = item.visitId === null ? undefined : reviewed.get(item.visitId);
    if (!visit || item.startedAt > visit.reviewedAt!) return item;

    covered.add(item.id);
    return { ...item, speciesId: visit.speciesId, speciesScore: 1 };
  });
  const kept = new Set<number>();

  // Reviewed visits, then the largest groups, choose first: a visit keeps its identifier (hence its
  // address).
  const weight = (group: typeof detections) =>
    (group.some(item => covered.has(item.id)) ? detections.length : 0) + group.length;
  const groups = groupSightings(detections, sureSpeciesScore, visitGapSeconds * 1000).sort(
    (a, b) => weight(b) - weight(a),
  );
  for (const group of groups) {
    const counts = new Map<number, number>();
    const checked = new Set<number>();
    for (const { id, visitId } of group) {
      if (visitId === null || kept.has(visitId)) continue;
      counts.set(visitId, (counts.get(visitId) ?? 0) + 1);
      if (covered.has(id)) checked.add(visitId);
    }

    const open = group.some(item => !item.endedAt);
    // A favorite stays one when its visit changes shape.
    const favorites = group.flatMap(item => known.get(item.visitId ?? -1)?.favoriteAt?.getTime() ?? []);
    const times = {
      siteId: camera.siteId,
      favoriteAt: favorites.length ? new Date(latest(favorites, -Infinity)) : null,
      startedAt: new Date(
        earliest(
          group.map(item => item.startedAt.getTime()),
          Infinity,
        ),
      ),
      endedAt: open
        ? null
        : new Date(
            latest(
              group.map(item => endOf(item)),
              -Infinity,
            ),
          ),
    };

    const rank = ([id, count]: [number, number]) => (checked.has(id) ? detections.length : 0) + count;
    let visitId = [...counts].sort((a, b) => rank(b) - rank(a))[0]?.[0];
    // The species of a reviewed visit is not recomputed.
    const values =
      visitId !== undefined && checked.has(visitId) ? times : { ...times, ...speciesOf(group, sureSpeciesScore) };

    if (visitId === undefined) visitId = tx.insert(visitTable).values(values).returning().get().id;
    else tx.update(visitTable).set(values).where(eq(visitTable.id, visitId)).run();
    kept.add(visitId);

    for (const ids of chunks(group.map(item => item.id)))
      tx.update(detectionTable).set({ visitId }).where(inArray(detectionTable.id, ids)).run();
  }

  // Visits emptied of their detections disappear.
  const emptied = [...previous].filter(id => !kept.has(id));
  for (const ids of chunks(emptied)) tx.delete(visitTable).where(inArray(visitTable.id, ids)).run();
};

/** Recomputes a visit's times from its detections, and its species if nobody set it. Empty, it disappears. */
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

  const open = detections.some(item => !item.endedAt);
  tx.update(visitTable)
    .set({
      startedAt: new Date(
        earliest(
          detections.map(item => item.startedAt.getTime()),
          Infinity,
        ),
      ),
      endedAt: open
        ? null
        : new Date(
            latest(
              detections.map(item => endOf(item)),
              -Infinity,
            ),
          ),
      ...(!visit.reviewedAt && speciesOf(detections, getSettings().sureSpeciesScore)),
    })
    .where(eq(visitTable.id, visitId))
    .run();
};
