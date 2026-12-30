import { defineHandler, getRequestHeader } from 'nitro/h3';

/** A photo of a bird taken from its visit's video (`<milliseconds>.jpg`), as it would be sent. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const at = /^(\d{1,9})\.jpg$/.exec(await routeName(event, 'photo'))?.[1];
  const id = await routeId(event);
  const bird = await observedBird(event, id, await routeId(event, 'speciesId'));
  const [photo] = at ? await videoPhotos(id, bird, [Number(at)]) : [];
  if (!photo) throw httpError(event, 404, 'inaturalist.blocker.noImage');
  return serveFile(photo.path, 'image/jpeg', getRequestHeader(event, 'range') ?? null, 'private, max-age=3600');
});
