import { defineHandler, getRouterParam } from 'nitro/h3';
import { listSiteSpecies } from '../../../../utils/site-species';

export default defineHandler(async event => {
  await requireAdmin(event);
  return listSiteSpecies(Number(getRouterParam(event, 'id')) || 0, requestLocale(event));
});
