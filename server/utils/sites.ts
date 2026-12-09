import { count, eq } from 'drizzle-orm';
import type { Site } from '../../shared/utils/site';
import { cameraTable, siteTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { listSiteSpecies } from './site-species';

/** The sites, with their cameras and their number of visits. */
export const listSites = async (): Promise<Site[]> => {
  const db = useDrizzle();
  const sites = await db.query.siteTable.findMany({ orderBy: { id: 'asc' } });
  const cameras = await db.query.cameraTable.findMany({ orderBy: { id: 'asc' } });
  const visits = new Map(
    db
      .select({ siteId: visitTable.siteId, total: count() })
      .from(visitTable)
      .groupBy(visitTable.siteId)
      .all()
      .map(({ siteId, total }) => [siteId, total]),
  );

  return sites.map(({ id, name, type, latitude, longitude, speciesFetchedAt }) => ({
    id,
    name,
    type,
    latitude,
    longitude,
    speciesFetchedAt: speciesFetchedAt?.toISOString() ?? null,
    allowedSpecies: listSiteSpecies(id).filter(item => item.allowed).length,
    cameras: cameras.filter(camera => camera.siteId === id).map(({ id, frigateName }) => ({ id, frigateName })),
    visits: visits.get(id) ?? 0,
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

/** The site requested by `?site=`, absent for all sites. */
export const siteParam = (query: Record<string, unknown>) => Number(query.site) || undefined;
