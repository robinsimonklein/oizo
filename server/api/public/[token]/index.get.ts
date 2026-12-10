import { defineHandler, getRouterParam } from 'nitro/h3';
import type { PublicShare } from '../../../../shared/utils/share';
import { findActiveShare, publicShare, recordShareView } from '../../../utils/share';

/** A shared page, without an account: the link's token is the only key. Each call counts as a view. */
export default defineHandler(async (event): Promise<PublicShare> => {
  const share = await findActiveShare(getRouterParam(event, 'token') ?? '');
  const page = share && (await publicShare(share, requestLocale(event)));
  if (!share || !page) throw httpError(event, 404, 'errors.shareNotFound');

  recordShareView(share);
  event.res.headers.set('cache-control', 'no-store');
  return page;
});
