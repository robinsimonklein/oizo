import { eq } from 'drizzle-orm';
import { defineHandler } from 'nitro/h3';
import type { Weather } from '../../../../shared/utils/weather';
import { siteTable } from '../../../database/schema';
import { weatherAt } from '../../../utils/weather';

/** The weather on a site right now: Open-Meteo's current quarter hour, with what the site's station measures. */
export default defineHandler(async (event): Promise<Weather | null> => {
  await requireSession(event);

  const id = await routeId(event);
  const site = useDrizzle().select().from(siteTable).where(eq(siteTable.id, id)).get();
  if (!site) throw httpError(event, 404, 'errors.siteNotFound');
  if (site.latitude === null || site.longitude === null) return null;

  const weather = weatherAt(id, new Date());
  return weather && { ...weather, time: weather.time.toISOString() };
});
