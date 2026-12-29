import { defineHandler } from 'nitro/h3';
import type { PublicShare } from '../../../../shared/utils/share';
import { publicShare, recordShareView } from '../../../utils/share';
import { routeShare } from '../../../utils/share-route';

/** A shared page, without an account: the link's token is the only key. Each call counts as a view. */
export default defineHandler(async (event): Promise<PublicShare> => {
  const share = await routeShare(event);
  const page = share && (await publicShare(share, requestLocale(event)));
  if (!share || !page) throw httpError(event, 404, 'errors.shareNotFound');

  recordShareView(share);
  event.res.headers.set('cache-control', 'no-store');
  return page;
});
