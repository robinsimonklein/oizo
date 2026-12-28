/** The work the application does by itself, in the order of its page: the visits, the garden, then the upkeep. */
export const JOBS = [
  'identify',
  'media',
  'sound',
  'backfill',
  'notify',
  'weather',
  'weather-stations',
  'reserve',
  'camera-view',
  'monitor',
  'visit-gap',
  'purge',
] as const;
export type JobName = (typeof JOBS)[number];

/** Minutes between two runs, as planned in `nuxt.config.ts`; `backfill` runs on each connection to the broker. */
export const JOB_MINUTES: Record<JobName, number | null> = {
  identify: 1,
  media: 1,
  sound: 1,
  backfill: null,
  weather: 15,
  'weather-stations': 10,
  reserve: 5,
  'camera-view': 5,
  notify: 1,
  monitor: 1,
  'visit-gap': 60,
  purge: 24 * 60,
};

/** The jobs an administrator can start: not the one that deletes, nor the one that writes to people. */
export const RUNNABLE_JOBS: readonly JobName[] = JOBS.filter(name => name !== 'purge' && name !== 'notify');

/** What a job waits for before it has anything to do. */
export type JobNeed = 'frigate' | 'model' | 'soundModel' | 'position' | 'station' | 'reserve';

export type JobStatus = {
  name: JobName;
  running: boolean;
  needs: JobNeed | null;
  /** The last run that ended since the application started, or nothing yet. */
  last: {
    /** When it ended, ISO date. */
    at: string;
    /** Milliseconds. */
    duration: number;
    /** Why it failed, even in part, or nothing when it did not. */
    error: string | null;
  } | null;
  /** Birds or visits that failed: to try again by itself later, and given up after several tries. */
  retrying: number;
  abandoned: number;
  /** When it runs next by itself, ISO date; nothing when that follows something else than the clock. */
  next: string | null;
  /** The last run that failed since the application started, even when later ones went well. */
  lastFailure: { at: string; error: string } | null;
};

export type JobsState = {
  jobs: JobStatus[];
  /** Detections that wait to be identified. */
  queue: number;
};
