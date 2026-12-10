import { defineHandler, getRouterParam } from 'nitro/h3';
import type { PublicVisitDetail } from '../../../../../../shared/utils/share';
import { findActiveShare, publicVisitDetail, shareVisit } from '../../../../../utils/share';

/** A visit shown by a link: its own, or one of its site's. */
export default defineHandler(async (event): Promise<PublicVisitDetail> => {
  const locale = requestLocale(event);
  const share = await findActiveShare(getRouterParam(event, 'token') ?? '');
  const visit = share && (await shareVisit(share, Number(getRouterParam(event, 'id')) || 0));
  if (!share || !visit) throw httpError(event, 404, 'errors.shareNotFound');

  event.res.headers.set('cache-control', 'no-store');
  return publicVisitDetail(share, visit, locale);
});
