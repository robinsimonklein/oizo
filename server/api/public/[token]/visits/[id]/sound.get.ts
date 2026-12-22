import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import type { VisitSound } from '../../../../../../shared/utils/sound';
import { findActiveShare, shareVisit } from '../../../../../utils/share';
import { visitSound } from '../../../../../utils/spectrogram';

/** The sound of a visit shown by a link. */
export default defineHandler(async (event): Promise<VisitSound> => {
  const token = getRouterParam(event, 'token') ?? '';
  const share = await findActiveShare(token);
  const visit = share && (await shareVisit(share, await routeId(event)));
  if (!visit) throw new HTTPError({ status: 404 });

  event.res.headers.set('cache-control', 'no-store');
  return visitSound(visit, `/api/public/${encodeURIComponent(token)}/visits/${visit.id}`);
});
