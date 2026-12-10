import { defineHandler, HTTPError, readBody } from 'nitro/h3';
import { ADMIN_ROLE } from '../../../shared/utils/account';
import { shareFormSchema } from '../../../shared/utils/share';
import { createShare, listShares } from '../../utils/share';

/** Creates a read-only public link: a visit (any account) or a whole site (administrators). */
export default defineHandler(async event => {
  const session = await requireSession(event);

  const body = shareFormSchema.safeParse(await readBody(event));
  if (!body.success) throw new HTTPError({ status: 400 });
  if (body.data.siteId && session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');

  const share = await createShare(body.data, session.user.id);
  if (!share) throw httpError(event, 404, body.data.visitId ? 'errors.visitNotFound' : 'errors.siteNotFound');

  const shares = await listShares(
    share.visitId ? { visitId: share.visitId } : { siteId: share.siteId! },
    requestLocale(event),
  );
  return shares.find(item => item.id === share.id)!;
});
