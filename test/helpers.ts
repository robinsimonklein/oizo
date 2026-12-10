import species from '../server/database/species.json';
import {
  cameraTable,
  detectionTable,
  siteSpeciesTable,
  speciesInfoTable,
  weatherTable,
  weatherStationReadingTable,
  weatherStationTable,
  integrationTable,
  notificationTable,
  notificationPreferenceTable,
  pushSubscriptionTable,
  userTable,
  siteTable,
  speciesTable,
  visitTable,
  shareTable,
} from '../server/database/schema';
import { useDrizzle } from '../server/utils/drizzle';
import type { Detection } from '../server/utils/frigate';

/** Text with the narrow and no-break spaces of the Intl formats replaced by plain spaces. */
export const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, ' ');

/** A moment of the test day, in seconds since 10 am. */
export const at = (seconds: number) => new Date(Date.UTC(2026, 11, 8, 10) + seconds * 1000);

export const detection = (
  frigateId: string,
  from: number,
  to: number | null,
  rest: Partial<Detection> = {},
): Detection => ({
  frigateId,
  camera: 'mangeoire',
  startedAt: at(from),
  endedAt: to === null ? null : at(to),
  score: 0.8,
  hasSnapshot: true,
  hasClip: true,
  ...rest,
});

/** The model class matching a French name. */
export const classOf = (frenchName: string) => {
  const index = species.findIndex(label => label.fr === frenchName);
  if (index < 0) throw new Error(`Espèce inconnue : ${frenchName}`);
  return index;
};

export const emptyDatabase = () => {
  const db = useDrizzle();
  for (const table of [
    shareTable,
    notificationTable,
    notificationPreferenceTable,
    pushSubscriptionTable,
    userTable,
    weatherStationReadingTable,
    weatherStationTable,
    integrationTable,
    weatherTable,
    speciesInfoTable,
    siteSpeciesTable,
    detectionTable,
    visitTable,
    cameraTable,
    siteTable,
    speciesTable,
  ])
    db.delete(table).run();
};

/** The visits in order, with their detections and their species name. */
export const visits = async () => {
  const rows = await useDrizzle().query.visitTable.findMany({
    orderBy: { startedAt: 'asc' },
    with: { species: true, detections: { orderBy: { startedAt: 'asc' } } },
  });
  return rows.map(visit => ({
    id: visit.id,
    species: visit.species?.frenchName ?? null,
    score: visit.speciesScore,
    startedAt: visit.startedAt,
    endedAt: visit.endedAt,
    detections: visit.detections.map(item => item.id),
  }));
};
