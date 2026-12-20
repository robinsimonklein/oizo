import { JOBS, type JobName, type JobStatus } from '../../shared/utils/job';
import { jobsChanged } from './events';

// What the application does by itself, and how its last run went. In memory: after a restart, nothing has run yet.
const running = new Map<JobName, Promise<unknown>>();
const last = new Map<JobName, NonNullable<JobStatus['last']>>();

export const isJobRunning = (name: JobName) => running.has(name);

/**
 * Runs a job and keeps how it went. A job never runs twice at once: asked again meanwhile, the run in progress is
 * returned. A failure is kept, and thrown again.
 */
export const trackJob = <T>(name: JobName, run: () => T | Promise<T>): Promise<T> => {
  const current = running.get(name);
  if (current) return current as Promise<T>;

  const start = performance.now();
  const ended = (error: string | null) => {
    running.delete(name);
    last.set(name, { at: new Date().toISOString(), duration: Math.round(performance.now() - start), error });
    jobsChanged();
  };
  const promise = (async () => run())().then(
    result => {
      ended(null);
      return result;
    },
    (error: unknown) => {
      ended(error instanceof Error ? error.message : String(error));
      throw error;
    },
  );
  running.set(name, promise);
  jobsChanged();
  return promise;
};

export const jobStatuses = (): JobStatus[] =>
  JOBS.map(name => ({ name, running: running.has(name), last: last.get(name) ?? null }));

/** Forgets every past run (tests). */
export const resetJobs = () => last.clear();
