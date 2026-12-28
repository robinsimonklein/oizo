import { asc, desc, eq, isNull } from 'drizzle-orm';
import { detectionTable, settingTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { fetchDetections } from './frigate';
import { ingestDetection } from './ingest';

// Margin on the last known detection, to complete those that changed since.
const OVERLAP = 60 * 60_000;

// From the oldest detection still open, otherwise from the last known one. Everything, on an empty database.
const resumeFrom = () => {
  const db = useDrizzle();
  const open = db
    .select()
    .from(detectionTable)
    .where(isNull(detectionTable.endedAt))
    .orderBy(asc(detectionTable.startedAt))
    .limit(1)
    .get();
  const last = db.select().from(detectionTable).orderBy(desc(detectionTable.startedAt)).limit(1).get();

  const from = open ?? last;
  return from && new Date(from.startedAt.getTime() - OVERLAP);
};

// Where the catch-up in progress starts from. Kept until it succeeds, a restart included: birds go on arriving through
// MQTT meanwhile, and starting from the last of them would skip those of the outage.
const KEY = 'backfillFrom';

const startCatchUp = () => {
  const db = useDrizzle();
  const kept = db.select().from(settingTable).where(eq(settingTable.key, KEY)).get()?.value;
  if (typeof kept === 'number') return new Date(kept);
  const from = resumeFrom();
  db.insert(settingTable)
    .values({ key: KEY, value: from?.getTime() ?? 0, updatedAt: new Date() })
    .run();
  return from;
};

/** Picks up from Frigate's history what MQTT could not deliver. Can be replayed without duplicates. */
export const backfillDetections = async (frigateUrl: string) => {
  const detections = await fetchDetections(frigateUrl, startCatchUp());
  detections.forEach(ingestDetection);
  useDrizzle().delete(settingTable).where(eq(settingTable.key, KEY)).run();
  return detections.length;
};
