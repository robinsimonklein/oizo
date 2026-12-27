import { count, eq } from 'drizzle-orm';
import type { Translate } from '../../shared/utils/locale';
import type { Site } from '../../shared/utils/site';
import { cameraTable, siteTable, visitTable } from '../database/schema';
import { clearDaysKnown } from './camera-view';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { nightPauseState } from './night-pause';
import { listSiteSpecies } from './site-species';
import { siteStations } from './weather-stations';

/** The sites, with their cameras, their number of visits and their weather station. */
export const listSites = async (t: Translate = translator()): Promise<Site[]> => {
  const db = useDrizzle();
  const stations = siteStations(t);
  const sites = await db.query.siteTable.findMany({ orderBy: { id: 'asc' } });
  const cameras = await db.query.cameraTable.findMany({ orderBy: { id: 'asc' } });
  const clearDays = clearDaysKnown();
  const visits = new Map(
    db
      .select({ siteId: visitTable.siteId, total: count() })
      .from(visitTable)
      .groupBy(visitTable.siteId)
      .all()
      .map(({ siteId, total }) => [siteId, total]),
  );

  return sites.map(({ id, name, type, latitude, longitude, speciesFetchedAt, nightPause }) => ({
    id,
    name,
    type,
    latitude,
    longitude,
    nightPause,
    speciesFetchedAt: speciesFetchedAt?.toISOString() ?? null,
    allowedSpecies: listSiteSpecies(id).filter(item => item.allowed).length,
    cameras: cameras
      .filter(camera => camera.siteId === id)
      .map(camera => ({
        id: camera.id,
        frigateName: camera.frigateName,
        clearDays: clearDays.get(camera.id) ?? 0,
        nightPause: nightPauseState(camera),
      })),
    visits: visits.get(id) ?? 0,
    weatherStation: stations.get(id) ?? null,
  }));
};

/** Puts a Frigate camera on a site, adding it if unknown. */
export const assignCamera = (frigateName: string, siteId: number) => {
  const db = useDrizzle();
  const known = db.select().from(cameraTable).where(eq(cameraTable.frigateName, frigateName)).get();
  if (known) {
    db.update(cameraTable).set({ siteId }).where(eq(cameraTable.id, known.id)).run();
    return known.id;
  }
  return db.insert(cameraTable).values({ frigateName, siteId, createdAt: new Date() }).returning().get().id;
};

/** A site can only be deleted when empty: its visits would disappear with it. */
export const deleteSite = async (id: number) => {
  const db = useDrizzle();
  const used =
    (await db.$count(cameraTable, eq(cameraTable.siteId, id))) +
    (await db.$count(visitTable, eq(visitTable.siteId, id)));
  if (used) return false;
  db.delete(siteTable).where(eq(siteTable.id, id)).run();
  return true;
};
