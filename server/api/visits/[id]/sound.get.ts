import { defineHandler, HTTPError } from 'nitro/h3';
import type { VisitSound } from '../../../../shared/utils/sound';
import { visitSound } from '../../../utils/spectrogram';

/** What is known of a visit's sound: its spectrogram, drawn the first time it is asked (see `visitSpectrogram`). */
export default defineHandler(async (event): Promise<VisitSound> => {
  await requireSession(event);

  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: await routeId(event) },
    with: { detections: { with: { camera: true } } },
  });
  if (!visit) throw new HTTPError({ status: 404 });

  event.res.headers.set('cache-control', 'no-store');
  return visitSound(visit, `/api/visits/${visit.id}`);
});
