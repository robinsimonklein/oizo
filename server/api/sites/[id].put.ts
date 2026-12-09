import { eq } from 'drizzle-orm';
import { defineHandler, getRouterParam, readBody } from 'nitro/h3';
import { siteSchema } from '../../../shared/utils/site';
import { siteTable } from '../../database/schema';
import { updateSpeciesIfMoved } from '../../utils/site-species';
import { updateWeatherIfMoved } from '../../utils/weather';

export default defineHandler(async event => {
  await requireAdmin(event);

  const body = siteSchema(translatorFor(event)).safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.siteInvalid');

  const db = useDrizzle();
  const id = Number(getRouterParam(event, 'id')) || 0;
  const before = db.select().from(siteTable).where(eq(siteTable.id, id)).get();
  if (!before) throw httpError(event, 404, 'errors.siteNotFound');

  const site = db.update(siteTable).set(body.data).where(eq(siteTable.id, id)).returning().get()!;
  updateWeatherIfMoved(before, site);
  return { ...site, speciesError: await updateSpeciesIfMoved(before, site) };
});
