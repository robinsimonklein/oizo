import { defineHandler, getValidatedQuery, HTTPError } from 'nitro/h3';
import { z } from 'zod';

const querySchema = z.object({ v: z.string() });

/** A visit's spectrogram image, as `sound` names it: its address changes with it, so it is kept for good. */
export default defineHandler(async event => {
  await requireSession(event);
  const { v } = await getValidatedQuery(event, querySchema);

  const path = spectrogramImage(await routeId(event), v);
  if (!path) throw new HTTPError({ status: 404 });
  return serveFile(path, 'image/webp', null, 'private, max-age=31536000, immutable');
});
