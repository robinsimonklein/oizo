import { and, gte, isNotNull, isNull, lt, lte, or, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { JobName } from '../../shared/utils/job';
import { detectionTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { DAY, MINUTE } from '../../shared/utils/time';

// What failed for one bird or one visit is tried again later and later, then given up. An unreachable Frigate does not
// count: only what it refuses, or a file that cannot be read.

/** Minutes before each new try: a passing failure is made up for at once, a long one within about a day. */
const DELAYS = [1, 10, 2 * 60, 24 * 60];
export const MAX_TRIES = DELAYS.length + 1;
/** Failures after which nothing waits for a bird or a video any more (its visit, its notification): it is still tried. */
export const PATIENCE = 3;

/**
 * When to try again after `attempts` failures. The last one keeps its time too: that is what tells something given up
 * from something that no longer exists at Frigate, or that was deleted here, which has none.
 */
export const retryAt = (attempts: number, now = Date.now()) => new Date(now + (DELAYS[attempts - 1] ?? 0) * MINUTE);

/** What may be tried now. */
export const isDue = (attempts: SQLiteColumn, retry: SQLiteColumn, now = Date.now()) =>
  and(lt(attempts, MAX_TRIES), or(isNull(retry), lte(retry, new Date(now))));

type Work = {
  table: typeof detectionTable | typeof visitTable;
  attempts: SQLiteColumn;
  retry: SQLiteColumn;
  /** Still worth doing: neither done, nor removed, nor settled by hand since. */
  wanted: (_now: number) => SQL | undefined;
  /** Tried again at once, given up or not. */
  reset: () => Record<string, unknown>;
};

/** Older failures are left as they are: Frigate rarely keeps anything that long, and they would be shown for good. */
const isRecent = (startedAt: SQLiteColumn, now: number) => gte(startedAt, new Date(now - 30 * DAY));
const isWantedBird = (now: number) => and(isNull(detectionTable.dismissedAt), isRecent(detectionTable.startedAt, now));

/** A video older than the retention of videos would be deleted the night after. */
const isKept = (now: number) => {
  const { saveClips, clipRetentionDays } = getSettings();
  if (!saveClips) return lt(visitTable.id, 0);
  return clipRetentionDays ? gte(visitTable.endedAt, new Date(now - clipRetentionDays * DAY)) : undefined;
};

const WORK: Partial<Record<JobName, Work[]>> = {
  identify: [
    {
      table: detectionTable,
      attempts: detectionTable.identificationAttempts,
      retry: detectionTable.identificationRetryAt,
      wanted: now => and(isWantedBird(now), isNull(detectionTable.identifiedAt), isNull(detectionTable.reviewedAt)),
      reset: () => ({ identificationAttempts: 0, identificationRetryAt: null }),
    },
  ],
  media: [
    {
      table: detectionTable,
      attempts: detectionTable.mediaAttempts,
      retry: detectionTable.mediaRetryAt,
      wanted: now => and(isWantedBird(now), isNull(detectionTable.mediaSavedAt)),
      reset: () => ({ mediaAttempts: 0, mediaRetryAt: null }),
    },
    {
      table: visitTable,
      attempts: visitTable.clipAttempts,
      retry: visitTable.clipRetryAt,
      wanted: now => and(isKept(now), isRecent(visitTable.startedAt, now)),
      reset: () => ({ clipAttempts: 0, clipRetryAt: null }),
    },
  ],
  sound: [
    {
      table: visitTable,
      attempts: visitTable.soundAttempts,
      retry: visitTable.soundRetryAt,
      wanted: now => isRecent(visitTable.startedAt, now),
      reset: () => ({ soundAttempts: 0, soundRetryAt: null }),
    },
  ],
};

const count = (name: JobName, now: number, which: (_work: Work) => SQL | undefined) =>
  (WORK[name] ?? []).reduce(
    (total, work) =>
      total +
      useDrizzle()
        .select({ id: work.table.id })
        .from(work.table)
        .where(and(isNotNull(work.retry), which(work), work.wanted(now)))
        .all().length,
    0,
  );

/** How many birds or visits a job will try again by itself, and how many it gave up. */
export const pendingRetries = (name: JobName, now = Date.now()) => ({
  retrying: count(name, now, ({ attempts }) => lt(attempts, MAX_TRIES)),
  abandoned: count(name, now, ({ attempts }) => gte(attempts, MAX_TRIES)),
});

/**
 * Lets a job try at once what failed, given up or not. What was done, removed or settled by hand since is left alone,
 * as is what Frigate no longer has.
 */
export const giveAnotherTry = (name: JobName, now = Date.now()) => {
  for (const work of WORK[name] ?? [])
    useDrizzle()
      .update(work.table)
      .set(work.reset())
      .where(and(isNotNull(work.retry), work.wanted(now)))
      .run();
};
