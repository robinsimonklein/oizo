import { defineHandler, readBody } from 'nitro/h3';
import { siteSchema } from '../../../shared/utils/site';
import { siteTable } from '../../database/schema';
import { updateSpeciesIfMoved } from '../../utils/site-species';
import { updateWeatherIfMoved } from '../../utils/weather';

export default defineHandler(async event => {
  await requireAdmin(event);

  const body = siteSchema(translatorFor(event)).safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.siteInvalid');

  const site = useDrizzle()
    .insert(siteTable)
    .values({ ...body.data, createdAt: new Date() })
    .returning()
    .get();
  updateWeatherIfMoved(undefined, site);
  return { ...site, speciesError: await updateSpeciesIfMoved(undefined, site) };
});
