import { asc, desc, isNull } from 'drizzle-orm';
import { detectionTable } from '../database/schema';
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

/** Picks up from Frigate's history what MQTT could not deliver. Can be replayed without duplicates. */
export const backfillDetections = async (frigateUrl: string) => {
  const detections = await fetchDetections(frigateUrl, resumeFrom());
  detections.forEach(ingestDetection);
  return detections.length;
};
