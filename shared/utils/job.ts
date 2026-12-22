/** The work the application does by itself, as the "System" screen lists it. */
export const JOBS = [
  'identify',
  'media',
  'sound',
  'backfill',
  'notify',
  'monitor',
  'reserve',
  'camera-view',
  'weather',
  'weather-stations',
  'visit-gap',
  'purge',
] as const;
export type JobName = (typeof JOBS)[number];

export type JobStatus = {
  name: JobName;
  running: boolean;
  /** The last run that ended since the application started, or nothing yet. */
  last: {
    /** When it ended, ISO date. */
    at: string;
    /** Milliseconds. */
    duration: number;
    /** Why it failed, or nothing when it did not. */
    error: string | null;
  } | null;
};

export type JobsState = {
  jobs: JobStatus[];
  /** Detections that wait to be identified. */
  queue: number;
};
