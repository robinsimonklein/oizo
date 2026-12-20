import { eq } from 'drizzle-orm';
import { cameraTable, detectionTable, siteTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { camerasChanged, detectionChanged } from './events';
import type { Detection } from './frigate';
import { regroupVisits } from './visits';

type Transaction = Parameters<Parameters<ReturnType<typeof useDrizzle>['transaction']>[0]>[0];

// An unknown camera creates its site, until the "Sites and cameras" screen is used.
const findCamera = (tx: Transaction, frigateName: string) => {
  const known = tx.select().from(cameraTable).where(eq(cameraTable.frigateName, frigateName)).get();
  if (known) return known;

  const createdAt = new Date();
  const name = frigateName.charAt(0).toUpperCase() + frigateName.slice(1);
  const site = tx.insert(siteTable).values({ name, type: 'feeder', createdAt }).returning().get();
  return tx.insert(cameraTable).values({ siteId: site.id, frigateName, createdAt }).returning().get();
};

/** Saves a detection (several messages complete it) and puts it in a visit. */
export const ingestDetection = ({ frigateId, camera: frigateName, ...detection }: Detection) => {
  let newCamera = false;
  useDrizzle().transaction(tx => {
    const known = tx.select().from(detectionTable).where(eq(detectionTable.id, frigateId)).get();

    if (known) {
      tx.update(detectionTable).set(detection).where(eq(detectionTable.id, frigateId)).run();
    } else {
      newCamera = !tx.select().from(cameraTable).where(eq(cameraTable.frigateName, frigateName)).get();
      const camera = findCamera(tx, frigateName);
      tx.insert(detectionTable)
        .values({ id: frigateId, cameraId: camera.id, ...detection })
        .run();
    }
    regroupVisits(tx, frigateId);
  });
  if (newCamera) camerasChanged();
  detectionChanged(frigateId);
};
