import { defineHandler, getRouterParam } from 'nitro/h3';

export default defineHandler(async event => {
  await requireAdmin(event);

  if (!(await deleteSite(Number(getRouterParam(event, 'id')) || 0))) {
    throw httpError(event, 409, 'errors.siteInUse');
  }
  return { ok: true };
});
