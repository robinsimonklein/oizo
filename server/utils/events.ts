import { eq } from 'drizzle-orm';
import type { VisitsEvent } from '../../shared/utils/events';
import { cameraTable, detectionTable } from '../database/schema';
import { useDrizzle } from './drizzle';

// The application's events, for the browsers that listen to them (`/api/events`). One process, one SQLite database:
// they stay in memory.

// eslint-disable-next-line no-unused-vars
type Listener = (event: VisitsEvent) => void;

/**
 * A site says at most once per window that its visits changed: Frigate completes a detection with many messages, and
 * a backfill brings hundreds at once.
 */
export const EVENT_WINDOW_MS = 2000;
/** Above this many visits changed in one window, the event lists none: the whole site changed. */
export const MAX_EVENT_VISITS = 50;

const listeners = new Set<Listener>();
const windows = new Map<number, { visitIds: Set<number>; changed: boolean }>();

const emit = (siteId: number, visitIds: Set<number>) => {
  const event: VisitsEvent = {
    type: 'visits',
    siteId,
    visitIds: visitIds.size > MAX_EVENT_VISITS ? [] : [...visitIds],
  };
  for (const listener of listeners) listener(event);
};

const openWindow = (siteId: number) => {
  windows.set(siteId, { visitIds: new Set(), changed: false });
  setTimeout(() => {
    const open = windows.get(siteId);
    windows.delete(siteId);
    if (!open?.changed || !listeners.size) return;
    // What changed meanwhile is said at once, and opens the next window.
    emit(siteId, open.visitIds);
    openWindow(siteId);
  }, EVENT_WINDOW_MS).unref();
};

/** Listens to the events; the function returned stops listening. */
export const onAppEvent = (listener: Listener) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Says that visits of a site changed: at once, then at most once per window. */
export const visitsChanged = (siteId: number, visitId: number | null) => {
  if (!listeners.size) return;

  const open = windows.get(siteId);
  if (open) {
    open.changed = true;
    if (visitId !== null) open.visitIds.add(visitId);
    return;
  }
  emit(siteId, new Set(visitId === null ? [] : [visitId]));
  openWindow(siteId);
};

/** Says that a detection changed (new, completed, identified): its visit, where it is now. */
export const detectionChanged = (detectionId: string) => {
  if (!listeners.size) return;

  const row = useDrizzle()
    .select({ siteId: cameraTable.siteId, visitId: detectionTable.visitId })
    .from(detectionTable)
    .innerJoin(cameraTable, eq(cameraTable.id, detectionTable.cameraId))
    .where(eq(detectionTable.id, detectionId))
    .get();
  if (row) visitsChanged(row.siteId, row.visitId);
};
