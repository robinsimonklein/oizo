import { defineHandler, getRequestHeader } from 'nitro/h3';

/** The sound that would be sent with a species' observation, to listen to it first. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const id = await routeId(event);
  const speciesId = await routeId(event, 'speciesId');
  const bird = await observedBird(event, id, speciesId);
  const path = await inaturalistSound(id, speciesId, bird.id);
  if (!path) throw httpError(event, 404, 'inaturalist.soundUnavailable');
  return serveFile(path, 'audio/mp4', getRequestHeader(event, 'range') ?? null, 'private, no-cache');
});
