import { defineHandler } from 'nitro/h3';

/** Cancels a link (administrators). */
export default defineHandler(async event => {
  await requireAdmin(event);
  if (!deleteAccountLink(await routeId(event))) throw httpError(event, 404, 'errors.accountLinkInvalid');
  return { ok: true };
});
