import { defineHandler } from 'nitro/h3';

export default defineHandler(async event => {
  await requireAdmin(event);

  if (!(await deleteSite(await routeId(event)))) {
    throw httpError(event, 409, 'errors.siteInUse');
  }
  return { ok: true };
});
