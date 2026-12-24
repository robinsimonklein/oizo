import { defineHandler, HTTPError } from 'nitro/h3';
import type { VisitSound } from '../../../../shared/utils/sound';
import { heardSpecies } from '../../../utils/sound-analysis';
import { soundTrial } from '../../../utils/sound-trial';
import { visitSpectrogramRef } from '../../../utils/spectrogram';

/**
 * What is known of a visit's sound: its spectrogram, drawn the first time it is asked (see `visitSpectrogram`), and
 * the species the sound model heard, with what they would change to its birds' species (`soundTrial`).
 */
export default defineHandler(async (event): Promise<VisitSound> => {
  await requireSession(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: await routeId(event) },
    with: { detections: { with: { camera: true } } },
  });
  if (!visit) throw new HTTPError({ status: 404 });

  event.res.headers.set('cache-control', 'no-store');
  return {
    spectrogram: await visitSpectrogramRef(visit, `/api/visits/${visit.id}`),
    listened: visit.soundModel !== null,
    heard: heardSpecies(visit, requestLocale(event)),
    trial: soundTrial(visit, requestLocale(event)),
  };
});
