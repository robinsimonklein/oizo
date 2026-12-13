import { eq } from 'drizzle-orm';
import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { siteTable } from '../../../database/schema';
import { linkStation } from '../../../utils/weather-stations';

// `station: null` unlinks the site's station.
const bodySchema = z.object({
  station: z.object({ provider: z.string().min(1), id: z.string().min(1) }).nullable(),
});

/** Links a local weather station to a site: its values replace Open-Meteo's for the fields it measures. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.stationUnavailable'));

  const id = await routeId(event);
  if (!useDrizzle().select().from(siteTable).where(eq(siteTable.id, id)).get())
    throw httpError(event, 404, 'errors.siteNotFound');
  try {
    await linkStation(id, body.station);
  } catch (error) {
    throw httpError(event, 400, error instanceof TranslatedError ? error.key : 'common.error');
  }
  return { ok: true };
});
