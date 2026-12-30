import { defineHandler, getRequestHeader } from 'nitro/h3';

/** The whole sound of a visit, to listen to the passage chosen in it before it is sent. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const id = await routeId(event);
  const speciesId = await routeId(event, 'speciesId');
  await observedBird(event, id, speciesId);
  const offer = await inaturalistSoundOffer(id, speciesId);
  const path = offer && (await cutInaturalistSound(id, { start: 0, end: offer.duration }));
  if (!path) throw httpError(event, 404, 'inaturalist.soundUnavailable');
  return serveFile(path, 'audio/mp4', getRequestHeader(event, 'range') ?? null, 'private, no-cache');
});
