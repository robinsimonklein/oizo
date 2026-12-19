// Replays the grouping rules over a site's whole history: first to compare with the visits as they are, then, once
// the administrator agrees, to apply it. Visits locked by hand (merged or split) are never touched.

import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { RegroupChange, RegroupSite } from '../../shared/utils/grouping';
import { cameraTable, detectionTable, siteTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { endOf, groupSightings } from './grouping';
import { visitGapOf } from './visit-gap';
import { chunks, type Transaction, writeVisits } from './visits';

/** At most this many changes are described, the latest first. */
const LISTED_CHANGES = 20;

type DetectionRow = typeof detectionTable.$inferSelect;

const siteData = (tx: Transaction, siteId: number) => {
  const cameraIds = tx
    .select({ id: cameraTable.id })
    .from(cameraTable)
    .where(eq(cameraTable.siteId, siteId))
    .all()
    .map(({ id }) => id);
  const detections = cameraIds.length
    ? tx
        .select()
        .from(detectionTable)
        .where(and(inArray(detectionTable.cameraId, cameraIds), isNull(detectionTable.dismissedAt)))
        .all()
    : [];
  const locked = new Set(
    tx
      .select({ id: visitTable.id })
      .from(visitTable)
      .where(and(eq(visitTable.siteId, siteId), isNotNull(visitTable.lockedAt)))
      .all()
      .map(({ id }) => id),
  );
  const free = detections.filter(item => item.visitId === null || !locked.has(item.visitId));
  return { free, locked: locked.size };
};

/**
 * Compares two groupings of the same detections: their changes are the smallest sets of detections that the two
 * agree on, made of several visits on one side or the other.
 */
export const compareGroupings = (groups: DetectionRow[][]) => {
  // Detections joined when they share a visit, now or after: each connected set is one change, or none.
  const parent = new Map<string, string>();
  const find = (id: string) => {
    let root = id;
    while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!;
    for (let node = id; node !== root;) {
      const up = parent.get(node)!;
      parent.set(node, root);
      node = up;
    }
    return root;
  };
  const join = (a: string, b: string) => {
    const [first, second] = [find(a), find(b)];
    if (first !== second) parent.set(first, second);
  };

  const firstOfVisit = new Map<number, string>();
  for (const group of groups)
    for (const item of group) {
      join(item.id, group[0]!.id);
      if (item.visitId === null) continue;
      const first = firstOfVisit.get(item.visitId);
      if (first === undefined) firstOfVisit.set(item.visitId, item.id);
      else join(item.id, first);
    }

  const sets = new Map<string, { groups: Set<DetectionRow[]>; before: Set<number | null>; items: DetectionRow[] }>();
  for (const group of groups)
    for (const item of group) {
      const root = find(item.id);
      const set = sets.get(root) ?? { groups: new Set(), before: new Set(), items: [] };
      set.groups.add(group);
      set.before.add(item.visitId);
      set.items.push(item);
      sets.set(root, set);
    }

  const changes: (RegroupChange & { startedAt: Date })[] = [];
  // The groups to write: those of the changes alone, which share no visit with the others.
  const changed: DetectionRow[][] = [];
  let unchanged = 0;
  for (const set of sets.values()) {
    const before = [...set.before];
    if (set.groups.size === 1 && before.length === 1 && before[0] !== null) {
      unchanged++;
      continue;
    }
    changed.push(...set.groups);
    changes.push({
      startedAt: new Date(Math.min(...set.items.map(item => item.startedAt.getTime()))),
      endedAt: new Date(Math.max(...set.items.map(item => endOf(item)))),
      before: before.sort((a, b) => (a ?? -1) - (b ?? -1)),
      after: set.groups.size,
    });
  }
  changes.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  return { changes, changed, unchanged };
};

const planSite = (tx: Transaction, site: typeof siteTable.$inferSelect) => {
  const { free, locked } = siteData(tx, site.id);
  const gap = visitGapOf(site);
  const groups = groupSightings(free, gap);
  const { changes, changed, unchanged } = compareGroupings(groups);
  const summary: RegroupSite = {
    siteId: site.id,
    name: site.name,
    gapSeconds: gap / 1000,
    visits: new Set(free.flatMap(item => item.visitId ?? [])).size,
    regrouped: groups.length,
    unchanged,
    locked,
    changes: changes.slice(0, LISTED_CHANGES),
  };
  return { summary, changed };
};

/** What the current rules would make of every site's history, compared with its visits as they are. */
export const previewRegrouping = () =>
  useDrizzle().transaction(tx =>
    tx
      .select()
      .from(siteTable)
      .orderBy(siteTable.name)
      .all()
      .map(site => planSite(tx, site).summary),
  );

/** Regroups every site's history with the current rules. Visits locked by hand stay as they are. */
export const applyRegrouping = () =>
  useDrizzle().transaction(tx =>
    tx
      .select()
      .from(siteTable)
      .orderBy(siteTable.name)
      .all()
      .map(site => {
        const { summary, changed } = planSite(tx, site);
        const ids = [...new Set(changed.flat().flatMap(item => item.visitId ?? []))];
        const known = new Map(
          chunks(ids)
            .flatMap(slice => tx.select().from(visitTable).where(inArray(visitTable.id, slice)).all())
            .map(visit => [visit.id, visit]),
        );
        writeVisits(tx, site.id, changed, known);
        return summary;
      }),
  );
