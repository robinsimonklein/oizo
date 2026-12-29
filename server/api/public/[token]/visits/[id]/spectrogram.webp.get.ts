import { defineHandler, getValidatedQuery, HTTPError } from 'nitro/h3';
import { z } from 'zod';
import { serveFile } from '../../../../../utils/media-store';
import { routeShareVisit } from '../../../../../utils/share-route';
import { spectrogramImage } from '../../../../../utils/spectrogram';

const querySchema = z.object({ v: z.string() });

/** The spectrogram of a visit shown by a link; not kept by the browser beyond the link's life. */
export default defineHandler(async event => {
  const { v } = await getValidatedQuery(event, querySchema);
  const found = await routeShareVisit(event);
  const path = found && spectrogramImage(found.visit.id, v);
  if (!path) throw new HTTPError({ status: 404 });
  return serveFile(path, 'image/webp', null, 'private, max-age=3600');
});
