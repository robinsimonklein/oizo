import { defineHandler } from 'nitro/h3';
import type { InaturalistSound } from '../../../../../../shared/utils/inaturalist';

/** The passage proposed as the sound of a species' observation, and the length of the video it is taken from. */
export default defineHandler(async (event): Promise<InaturalistSound> => {
  await requireAdmin(event);
  const id = await routeId(event);
  const speciesId = await routeId(event, 'speciesId');
  await observedBird(event, id, speciesId);
  const offer = await inaturalistSoundOffer(id, speciesId);
  if (!offer) throw httpError(event, 404, 'inaturalist.soundUnavailable');
  return offer;
});
