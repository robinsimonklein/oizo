import { eq } from 'drizzle-orm';
import { defineHandler, readValidatedBody } from 'nitro/h3';
import { siteSchema } from '../../../shared/utils/site';
import { siteTable } from '../../database/schema';
import { applyNightPauseSoon } from '../../utils/night-pause';
import { updateSpeciesIfMoved } from '../../utils/site-species';
import { updateWeatherIfMoved } from '../../utils/weather';

export default defineHandler(async event => {
  await requireAdmin(event);

  const body = await readValidatedBody(event, siteSchema(translatorFor(event)), refusedAs(event, 'errors.siteInvalid'));

  const db = useDrizzle();
  const id = await routeId(event);
  const before = db.select().from(siteTable).where(eq(siteTable.id, id)).get();
  if (!before) throw httpError(event, 404, 'errors.siteNotFound');

  const site = db.update(siteTable).set(body).where(eq(siteTable.id, id)).returning().get()!;
  updateWeatherIfMoved(before, site);
  applyNightPauseSoon();
  return { ...site, speciesError: await updateSpeciesIfMoved(before, site) };
});
