import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import type { VisitSound } from '../../../../../../shared/utils/sound';
import { findActiveShare, shareVisit } from '../../../../../utils/share';
import { heardSpecies } from '../../../../../utils/sound-analysis';
import { visitSpectrogramRef } from '../../../../../utils/spectrogram';

/** The sound of a visit shown by a link, without the trial of the identification: that is for the site's users. */
export default defineHandler(async (event): Promise<VisitSound> => {
  const token = getRouterParam(event, 'token') ?? '';
  const share = await findActiveShare(token);
  const visit = share && (await shareVisit(share, await routeId(event)));
  if (!visit) throw new HTTPError({ status: 404 });

  event.res.headers.set('cache-control', 'no-store');
  return {
    spectrogram: await visitSpectrogramRef(visit, `/api/public/${encodeURIComponent(token)}/visits/${visit.id}`),
    listened: visit.soundModel !== null,
    heard: heardSpecies(visit, requestLocale(event)),
    trial: null,
  };
});
