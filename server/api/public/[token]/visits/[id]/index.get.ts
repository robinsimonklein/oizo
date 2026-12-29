import { defineHandler } from 'nitro/h3';
import type { PublicVisitDetail } from '../../../../../../shared/utils/share';
import { publicVisitDetail } from '../../../../../utils/share';
import { routeShareVisit } from '../../../../../utils/share-route';

/** A visit shown by a link: its own, or one of its site's. */
export default defineHandler(async (event): Promise<PublicVisitDetail> => {
  const locale = requestLocale(event);
  const found = await routeShareVisit(event);
  if (!found) throw httpError(event, 404, 'errors.shareNotFound');

  event.res.headers.set('cache-control', 'no-store');
  return publicVisitDetail(found.share, found.visit, locale);
});
