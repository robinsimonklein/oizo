import { defineHandler } from 'nitro/h3';
import type { Share } from '../../../shared/utils/share';
import { listShares } from '../../utils/share';

/** The shared links the account may revoke: all of them, or with `site=<id>` those of a site. */
export default defineHandler(async (event): Promise<Share[]> => {
  const { user } = await requireSession(event);
  return listShares(user, await siteQuery(event), requestLocale(event));
});
