import { defineHandler, getRouterParam } from 'nitro/h3';
import { ADMIN_ROLE } from '../../../shared/utils/account';
import { deleteShare, findShareById } from '../../utils/share';

/** Revokes a link: its address stops working at once. A site's link is for administrators. */
export default defineHandler(async event => {
  const session = await requireSession(event);

  const share = await findShareById(Number(getRouterParam(event, 'id')) || 0);
  if (!share) throw httpError(event, 404, 'errors.shareNotFound');
  if (share.siteId !== null && session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');

  deleteShare(share.id);
  return { ok: true };
});
