/** Result of a Frigate connection test. */
export type FrigateCheck = { ok: true; version: string | null; cameras: string[] } | { ok: false; error: string };

export type BrokerStatus = {
  state: 'off' | 'connecting' | 'connected' | 'error';
  /** Last error, as long as the connection is not restored. */
  error: string | null;
  /** Last detection received, ISO date. */
  lastMessageAt: string | null;
};

/** Where the data lives, and what the database expects from these folders without finding it there. */
export type StorageStatus = {
  data: string;
  database: string;
  media: string;
  cache: string;
  problems: string[];
  /** The model that identified past birds is no longer in the cache folder: what may have happened. */
  modelLost: string | null;
};

/** The application's state, for the "System" screen. */
export type AppStatus = {
  /** Empty as long as Frigate is not configured. */
  frigate: FrigateCheck | null;
  broker: BrokerStatus;
  model: { present: boolean; path: string };
  identification: { pending: number };
  storage: StorageStatus;
  /** Images and videos copied from Frigate. */
  media: { size: number; files: number };
  database: { size: number; visits: number; detections: number; oldestVisit: string | null };
};
