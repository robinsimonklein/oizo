import { eq } from 'drizzle-orm';
import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import type { DayNormal } from '../../../../shared/utils/climate';
import { siteTable } from '../../../database/schema';
import { meanTemperature, normalOn } from '../../../utils/climate-normal';

// The browser's day: its bounds and its calendar day, which depend on its time zone.
const querySchema = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  day: z.coerce.number().int().min(101).max(1231),
});

/** A day on a site compared with its seasonal normal: the day's mean temperature, the forecast included. */
export default defineHandler(async (event): Promise<DayNormal | null> => {
  await requireSession(event);

  const id = await routeId(event);
  const { from, to, day } = await getValidatedQuery(event, querySchema);
  const site = useDrizzle().select().from(siteTable).where(eq(siteTable.id, id)).get();
  if (!site) throw httpError(event, 404, 'errors.siteNotFound');

  const normal = normalOn(id, day);
  const temperature = meanTemperature(id, from, to);
  return normal === null || temperature === null ? null : { temperature, normal };
});
