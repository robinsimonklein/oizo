import { defineHandler, getValidatedRouterParams } from 'nitro/h3';
import { z } from 'zod';

// The names Frigate accepts for a camera.
const paramsSchema = z.object({ name: z.string().regex(/^[\w-]{1,100}$/) });

/** The image of a camera Frigate declares, before it has a site: to recognize it when adding one. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { name } = await getValidatedRouterParams(event, paramsSchema);
  return relayFrigate(event, `api/${name}/latest.jpg?h=720`, 'image/jpeg', 'no-store');
});
