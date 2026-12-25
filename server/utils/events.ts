import { eq } from 'drizzle-orm';
import type { AppEvent } from '../../shared/utils/events';
import { cameraTable, detectionTable, siteTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';

// The application's events, for the browsers that listen to them (`/api/events`). One process, one SQLite database:
// they stay in memory.

// eslint-disable-next-line no-unused-vars
type Listener = (event: AppEvent) => void;

/**
 * A site says at most once per window that its visits changed: Frigate completes a detection with many messages, and
 * a backfill brings hundreds at once.
 */
export const EVENT_WINDOW_MS = 2000;
/** Above this many visits changed in one window, the event lists none: the whole site changed. */
export const MAX_EVENT_VISITS = 50;

/** What changed on a site: some visits, or `null` when any of them may have. */
type Changed = Set<number> | null;

/** Who listens, and with which account. */
const listeners = new Map<Listener, string | undefined>();
const windows = new Map<number, { visitIds: Changed; changed: boolean }>();

const emit = (event: AppEvent) => {
  for (const listener of listeners.keys()) listener(event);
};

/** To the tabs of one account alone. */
const emitTo = (userId: string, event: AppEvent) => {
  for (const [listener, listening] of listeners) if (listening === userId) listener(event);
};

const emitVisits = (siteId: number, visitIds: Changed) =>
  emit({ type: 'visits', siteId, visitIds: !visitIds || visitIds.size > MAX_EVENT_VISITS ? [] : [...visitIds] });

const openWindow = (siteId: number) => {
  windows.set(siteId, { visitIds: new Set(), changed: false });
  setTimeout(() => {
    const open = windows.get(siteId);
    windows.delete(siteId);
    if (!open?.changed || !listeners.size) return;
    // What changed meanwhile is said at once, and opens the next window.
    emitVisits(siteId, open.visitIds);
    openWindow(siteId);
  }, EVENT_WINDOW_MS).unref();
};

/** Listens to the events, those of the account `userId` included; the function returned stops listening. */
export const onAppEvent = (listener: Listener, userId?: string) => {
  listeners.set(listener, userId);
  return () => void listeners.delete(listener);
};

/**
 * Says that visits of a site changed: at once, then at most once per window. `visitId` names the one that did, `null`
 * says that any of them may have.
 */
export const visitsChanged = (siteId: number, visitId: number | null) => {
  if (!listeners.size) return;

  const open = windows.get(siteId);
  if (open) {
    open.changed = true;
    if (visitId === null) open.visitIds = null;
    else open.visitIds?.add(visitId);
    return;
  }
  emitVisits(siteId, visitId === null ? null : new Set([visitId]));
  openWindow(siteId);
};

/**
 * For a visit changed by hand (corrected, merged, split, removed): returns what says so once done. Its site is read
 * before the change, since the visit may be gone after it; the whole site is announced, since its birds may have moved
 * to other visits.
 */
export const visitChange = (visitId: number) => {
  const visit = useDrizzle()
    .select({ siteId: visitTable.siteId })
    .from(visitTable)
    .where(eq(visitTable.id, visitId))
    .get();
  return () => visit && visitsChanged(visit.siteId, null);
};

/** Says that visits of every site may have changed (history regrouped, old visits removed). */
export const allVisitsChanged = () => {
  if (!listeners.size) return;
  for (const { id } of useDrizzle().select({ id: siteTable.id }).from(siteTable).all()) visitsChanged(id, null);
};

/** Says that the detection listener's state changed. */
export const statusChanged = () => emit({ type: 'status' });

/** Says to an account's own tabs that its rights changed. */
export const accountChanged = (userId: string) => {
  emitTo(userId, { type: 'account' });
};

/** Says to an account's own tabs that a visit became its favorite, or no longer is. */
export const favoriteChanged = (userId: string, visitId: number) => {
  const visit = useDrizzle()
    .select({ siteId: visitTable.siteId })
    .from(visitTable)
    .where(eq(visitTable.id, visitId))
    .get();
  if (visit) emitTo(userId, { type: 'visits', siteId: visit.siteId, visitIds: [visitId] });
};

/** Says that a model's download started, went on or ended. */
export const modelChanged = () => emit({ type: 'model' });

/** Says that a camera went silent or came back, that its view got obstructed or clear again, or that the cameras are not the same. */
export const camerasChanged = () => emit({ type: 'cameras' });

/** Several jobs start every minute, most for a few milliseconds: what they say within this time makes one event. */
export const JOBS_WINDOW_MS = 500;
let jobsTimer: ReturnType<typeof setTimeout> | undefined;

/** Says that a job started or ended. */
export const jobsChanged = () => {
  if (jobsTimer || !listeners.size) return;
  jobsTimer = setTimeout(() => {
    jobsTimer = undefined;
    emit({ type: 'jobs' });
  }, JOBS_WINDOW_MS);
  jobsTimer.unref?.();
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

/** For a detection changed by hand: as `visitChange`. */
export const detectionChange = (detectionId: string) => {
  const row = useDrizzle()
    .select({ siteId: cameraTable.siteId })
    .from(detectionTable)
    .innerJoin(cameraTable, eq(cameraTable.id, detectionTable.cameraId))
    .where(eq(detectionTable.id, detectionId))
    .get();
  return () => row && visitsChanged(row.siteId, null);
};
