import { defineHandler, getQuery } from 'nitro/h3';
import type { Share } from '../../../shared/utils/share';
import { ADMIN_ROLE } from '../../../shared/utils/account';
import { listShares } from '../../utils/share';

/**
 * The shared links: `visit=<id>` those of a visit (any account), `site=<id>` those of a site, or all of them (both for
 * administrators, like the sites' settings).
 */
export default defineHandler(async (event): Promise<Share[]> => {
  const session = await requireSession(event);
  const query = getQuery(event);
  const visitId = Number(query.visit) || undefined;
  const siteId = Number(query.site) || undefined;
  if (!visitId && session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');

  return listShares(visitId ? { visitId } : { siteId }, requestLocale(event));
});
