import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';

/** The moments of a visit's video that can be sent as photos of a bird, in milliseconds: a few, or `more` of them. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { more } = await getValidatedQuery(event, z.object({ more: z.stringbool().default(false) }));
  const id = await routeId(event);
  const bird = await observedBird(event, id, await routeId(event, 'speciesId'));
  return (await videoPhotos(id, bird, { more })).map(({ at }) => at);
});
