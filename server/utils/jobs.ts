import { AsyncLocalStorage } from 'node:async_hooks';
import { JOB_MINUTES, JOBS, type JobName, type JobStatus } from '../../shared/utils/job';
import type { Translate } from '../../shared/utils/locale';
import { jobsChanged } from './events';
import { errorMessage, translator } from './i18n';

/** Why a run failed, on what (a site, a camera) when it has several to go through. */
type Failure = { error: unknown; about?: string };
type Run = { at: string; duration: number; failures: Failure[] };

// What the application does by itself, and how its last run went. In memory: after a restart, nothing has run yet.
const running = new Map<JobName, Promise<unknown>>();
const last = new Map<JobName, Run>();
const lastFailed = new Map<JobName, Run>();

// The failures of the run in progress, wherever in its code they happen.
const current = new AsyncLocalStorage<Failure[]>();

/**
 * Says that part of the job in progress failed, when the rest goes on: one site, one bird. The run then counts as
 * failed, with this reason. Outside of a job, does nothing.
 */
export const reportFailure = (error: unknown, about?: string) => void current.getStore()?.push({ error, about });

/** Whether the last run of a job failed: once it went well again, there is nothing left to try again. */
export const isJobFailing = (name: JobName) => !!last.get(name)?.failures.length;

// Minutes after the round time, as planned in `nuxt.config.ts`.
const OFFSETS: Partial<Record<JobName, number>> = { reserve: 2, 'visit-gap': 7, purge: 4 * 60 + 15 };

/** When the clock starts a job next, in the server's time zone, as the scheduled tasks. */
export const nextRun = (name: JobName, now = new Date()) => {
  const every = JOB_MINUTES[name];
  if (every === null) return null;
  const next = new Date(now);
  next.setHours(0, OFFSETS[name] ?? 0, 0, 0);
  // Minute by minute of the local day, so that a change of hour does not shift it.
  const passed = now.getHours() * 60 + now.getMinutes() - (OFFSETS[name] ?? 0);
  next.setMinutes(next.getMinutes() + (Math.floor(passed / every) + 1) * every);
  return next.toISOString();
};

export const isJobRunning = (name: JobName) => running.has(name);

/**
 * Runs a job and keeps how it went. A job never runs twice at once: asked again meanwhile, the run in progress is
 * returned. A failure is kept, and thrown again.
 */
export const trackJob = <T>(name: JobName, run: () => T | Promise<T>): Promise<T> => {
  const inProgress = running.get(name);
  if (inProgress) return inProgress as Promise<T>;

  const start = performance.now();
  const failures: Failure[] = [];
  const ended = () => {
    running.delete(name);
    const result = { at: new Date().toISOString(), duration: Math.round(performance.now() - start), failures };
    last.set(name, result);
    if (failures.length) lastFailed.set(name, result);
    jobsChanged();
  };
  const promise = current
    .run(failures, async () => run())
    .then(
      result => {
        ended();
        return result;
      },
      (error: unknown) => {
        failures.push({ error });
        ended();
        throw error;
      },
    );
  running.set(name, promise);
  jobsChanged();
  return promise;
};

/** The usual failures of a request in plain words, the others as they are. */
const reason = (error: unknown, t: Translate) => {
  const message = errorMessage(error, t);
  const answered = message.match(/^(.+) answered (\d{3})$/);
  if (answered) return t('jobs.reason.answered', { name: answered[1], status: answered[2] });
  if (error instanceof Error && error.name === 'TimeoutError') return t('jobs.reason.timeout');
  if (message === 'fetch failed') return t('jobs.reason.unreachable');
  return message;
};

/** Each reason once: twenty birds can fail for the same one. */
const reasons = (failures: Failure[], t: Translate) =>
  [...new Set(failures.map(({ error, about }) => (about ? `${about}: ${reason(error, t)}` : reason(error, t))))].join(
    ' · ',
  );

export const jobStatuses = (t: Translate = translator()): Omit<JobStatus, 'needs' | 'retrying' | 'abandoned'>[] =>
  JOBS.map(name => {
    const run = last.get(name);
    const failed = lastFailed.get(name);
    return {
      name,
      running: running.has(name),
      last: run
        ? { at: run.at, duration: run.duration, error: run.failures.length ? reasons(run.failures, t) : null }
        : null,
      next: nextRun(name),
      lastFailure: failed ? { at: failed.at, error: reasons(failed.failures, t) } : null,
    };
  });

/** Forgets every past run (tests). */
export const resetJobs = () => {
  last.clear();
  lastFailed.clear();
};
