import { defineHandler, HTTPError } from 'nitro/h3';
import type { VisitSound } from '../../../../../../shared/utils/sound';
import { routeShareVisit } from '../../../../../utils/share-route';
import { heardSpecies } from '../../../../../utils/sound-analysis';
import { visitSpectrogramRef } from '../../../../../utils/spectrogram';

/** The sound of a visit shown by a link, without the trial of the identification: that is for the site's users. */
export default defineHandler(async (event): Promise<VisitSound> => {
  const found = await routeShareVisit(event);
  if (!found) throw new HTTPError({ status: 404 });
  const { share, visit } = found;

  event.res.headers.set('cache-control', 'no-store');
  return {
    spectrogram: await visitSpectrogramRef(visit, `/api/public/${encodeURIComponent(share.token)}/visits/${visit.id}`),
    listened: visit.soundModel !== null,
    heard: heardSpecies(visit, requestLocale(event)),
    trial: null,
  };
});
