import { defineHandler } from 'nitro/h3';
import { listSiteSpecies } from '../../../../utils/site-species';

export default defineHandler(async event => {
  await requireAdmin(event);
  return listSiteSpecies(await routeId(event), requestLocale(event));
});
