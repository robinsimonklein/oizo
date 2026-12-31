import { eq } from 'drizzle-orm';
import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { DAY } from '../../../../../shared/utils/time';
import type { Weather } from '../../../../../shared/utils/weather';
import { siteTable } from '../../../../database/schema';

// The browser's day and the hours to come, which depend on its time zone: a few days at most.
const querySchema = z
  .object({ from: z.coerce.date(), to: z.coerce.date() })
  .refine(({ from, to }) => from < to && to.getTime() - from.getTime() <= 4 * DAY);

/** The weather of a site hour by hour: what was measured, then Open-Meteo's forecast for the hours to come. */
export default defineHandler(async (event): Promise<Weather[]> => {
  await requireSession(event);

  const id = await routeId(event);
  const { from, to } = await getValidatedQuery(event, querySchema);
  const site = useDrizzle().select().from(siteTable).where(eq(siteTable.id, id)).get();
  if (!site) throw httpError(event, 404, 'errors.siteNotFound');
  if (site.latitude === null || site.longitude === null) return [];

  return weatherBetween(from, to, id).map(({ time, areaTemperature: _, siteId: __, ...hour }) => ({
    ...hour,
    time: time.toISOString(),
  }));
});
