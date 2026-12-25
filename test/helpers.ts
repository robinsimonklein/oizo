import species from '../server/database/species.json';
import {
  cameraTable,
  cameraViewTable,
  deviceTable,
  inaturalistObservationTable,
  detectionTable,
  siteSpeciesTable,
  speciesInfoTable,
  climateNormalTable,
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
  reserveTable,
  reserveViewTable,
  visitSoundTable,
  visitSpeciesTable,
} from '../server/database/schema';
import { eq } from 'drizzle-orm';
import { useDrizzle } from '../server/utils/drizzle';
import { regroupVisits } from '../server/utils/visits';
import type { Detection } from '../server/utils/frigate';

/** Text with the thin, narrow and no-break spaces of the Intl formats replaced by plain spaces. */
export const plain = (text: string) => text.replace(/[\u2009\u202f\u00a0]/g, ' ');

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

/** The English name of a species (the one the models' classes give), from its French name. */
export const englishOf = (frenchName: string) => {
  const entry = species.find(label => label.fr === frenchName);
  if (!entry) throw new Error(`Espèce inconnue : ${frenchName}`);
  return entry.en;
};

export const emptyDatabase = () => {
  const db = useDrizzle();
  for (const table of [
    inaturalistObservationTable,
    deviceTable,
    shareTable,
    notificationTable,
    notificationPreferenceTable,
    pushSubscriptionTable,
    userTable,
    weatherStationReadingTable,
    weatherStationTable,
    integrationTable,
    climateNormalTable,
    weatherTable,
    speciesInfoTable,
    siteSpeciesTable,
    detectionTable,
    visitSoundTable,
    visitSpeciesTable,
    visitTable,
    reserveViewTable,
    reserveTable,
    cameraViewTable,
    cameraTable,
    siteTable,
    speciesTable,
  ])
    db.delete(table).run();
};

/** An account, whose name is its identifier. */
export const addAccount = (id: string) => {
  const now = new Date();
  useDrizzle()
    .insert(userTable)
    .values({ id, name: id, email: `${id}@oizo.invalid`, emailVerified: false, createdAt: now, updatedAt: now })
    .run();
};

/** The visits in order, with their detections and the French names of their species, the most seen first. */
export const visits = async () => {
  const rows = await useDrizzle().query.visitTable.findMany({
    orderBy: { startedAt: 'asc' },
    with: { species: { with: { species: true } }, detections: { orderBy: { startedAt: 'asc' } } },
  });
  return rows.map(visit => ({
    id: visit.id,
    species: [...visit.species]
      .sort(
        (a, b) =>
          b.detections - a.detections ||
          (b.score ?? 0) - (a.score ?? 0) ||
          a.species.frenchName.localeCompare(b.species.frenchName),
      )
      .map(item => item.species.frenchName),
    startedAt: visit.startedAt,
    endedAt: visit.endedAt,
    detections: visit.detections.map(item => item.id),
  }));
};

/** Sets a detection's species, as the identification would, and recomputes its visit. */
export const identifyAs = (
  id: string,
  speciesId: number,
  speciesScore: number,
  rest: Partial<typeof detectionTable.$inferInsert> = {},
) =>
  useDrizzle().transaction(tx => {
    tx.update(detectionTable)
      .set({ speciesId, speciesScore, identifiedAt: new Date(), ...rest })
      .where(eq(detectionTable.id, id))
      .run();
    regroupVisits(tx, id);
  });
