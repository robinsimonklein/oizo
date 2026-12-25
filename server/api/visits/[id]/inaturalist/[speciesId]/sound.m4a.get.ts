import { defineHandler, getRequestHeader } from 'nitro/h3';

/** The passage that would be sent with a species' observation, to listen to it first. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const id = await routeId(event);
  const clip = inaturalistSoundClip(id, await routeId(event, 'speciesId'));
  const path = clip && (await cutInaturalistSound(id, clip));
  if (!path) throw httpError(event, 404, 'inaturalist.soundUnavailable');
  return serveFile(path, 'audio/mp4', getRequestHeader(event, 'range') ?? null, 'private, no-cache');
});
