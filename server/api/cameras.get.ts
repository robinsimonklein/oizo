import { max } from 'drizzle-orm';
import { defineHandler } from 'nitro/h3';
import { detectionTable } from '../database/schema';
import { isCameraOnline } from '../utils/camera-state';
import { listReserves } from '../utils/reserve';
import { obstructionOf } from '../utils/camera-view';

/** The known cameras, most recently active first: the one the home page shows when no site is selected. */
export default defineHandler(async event => {
  await requireSession(event);

  const db = useDrizzle();
  const cameras = await db.query.cameraTable.findMany({ with: { site: true }, orderBy: { id: 'asc' } });
  const lastSeen = new Map(
    db
      .select({ cameraId: detectionTable.cameraId, at: max(detectionTable.startedAt) })
      .from(detectionTable)
      .groupBy(detectionTable.cameraId)
      .all()
      .map(row => [row.cameraId, row.at?.getTime() ?? 0]),
  );

  const reserves = listReserves();
  return cameras
    .map(camera => ({
      id: camera.id,
      siteId: camera.site.id,
      site: camera.site.name,
      online: isCameraOnline(camera.frigateName),
      obstruction: obstructionOf(camera),
      reserve: reserves.get(camera.id) ?? null,
    }))
    .sort((a, b) => (lastSeen.get(b.id) ?? 0) - (lastSeen.get(a.id) ?? 0) || a.id - b.id);
});
