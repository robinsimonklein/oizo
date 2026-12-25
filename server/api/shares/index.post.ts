import { defineHandler, readValidatedBody } from 'nitro/h3';
import { ADMIN_ROLE } from '../../../shared/utils/account';
import { shareFormSchema } from '../../../shared/utils/share';
import { createShare, listShares, prepareSharePreview } from '../../utils/share';

/** Creates a read-only public link: a visit (any account) or a whole site (administrators). */
export default defineHandler(async event => {
  const session = await requireSession(event, { own: true });

  const body = await readValidatedBody(event, shareFormSchema);
  if (body.siteId && session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');

  const share = await createShare(body, session.user.id);
  if (!share) throw httpError(event, 404, body.visitId ? 'errors.visitNotFound' : 'errors.siteNotFound');
  // Not awaited: the link is ready at once, its preview's image a few seconds later.
  void prepareSharePreview(share).catch(() => {});

  const shares = await listShares(
    share.visitId ? { visitId: share.visitId } : { siteId: share.siteId! },
    requestLocale(event),
  );
  return shares.find(item => item.id === share.id)!;
});
