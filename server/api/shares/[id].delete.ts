import { defineHandler } from 'nitro/h3';
import { deleteShare, findShareById, mayRevoke } from '../../utils/share';

/** Revokes a link: its address stops working at once. A site's link is for administrators; observers only revoke their own. */
export default defineHandler(async event => {
  const session = await requireSession(event, { own: true });

  const share = await findShareById(await routeId(event));
  if (!share) throw httpError(event, 404, 'errors.shareNotFound');
  if (!mayRevoke(session.user, share))
    throw httpError(event, 403, share.siteId === null ? 'errors.observerReadOnly' : 'errors.adminOnly');

  deleteShare(share.id);
  return { ok: true };
});
