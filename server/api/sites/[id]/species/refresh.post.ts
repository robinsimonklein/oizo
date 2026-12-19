import { defineHandler } from 'nitro/h3';
import { refreshSiteSpecies } from '../../../../utils/site-species';

export default defineHandler(async event => {
  await requireAdmin(event);

  try {
    await refreshSiteSpecies(await routeId(event));
  } catch (error) {
    throw httpError(event, 502, 'errors.gbifUnavailable', { message: (error as Error).message });
  }
  return { ok: true };
});
