import { defineHandler } from 'nitro/h3';
import { ADMIN_ROLE, canEdit } from '../../../shared/utils/account';
import { deleteShare, findShareById } from '../../utils/share';

/** Revokes a link: its address stops working at once. A site's link is for administrators; observers only revoke their own. */
export default defineHandler(async event => {
  const session = await requireSession(event, { own: true });

  const share = await findShareById(await routeId(event));
  if (!share) throw httpError(event, 404, 'errors.shareNotFound');
  if (share.siteId !== null && session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');

  if (!canEdit(session.user.role) && share.createdBy !== session.user.id)
    throw httpError(event, 403, 'errors.observerReadOnly');

  deleteShare(share.id);
  return { ok: true };
});
