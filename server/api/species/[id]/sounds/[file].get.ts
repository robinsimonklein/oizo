import { eq } from 'drizzle-orm';
import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { speciesTable } from '../../../../database/schema';
import { serveFile } from '../../../../utils/media-store';
import { speciesSoundFile } from '../../../../utils/species-sound';

/**
 * An excerpt of one of the species' reference recordings (`<key>.m4a`) or its spectrogram (`<key>.webp`), as the
 * species names them. Slow the first time, the recording being downloaded; its address changes with it, so it is kept
 * for good.
 */
export default defineHandler(async event => {
  await requireSession(event);

  const id = await routeId(event);
  const file = getRouterParam(event, 'file') ?? '';
  const species = useDrizzle().select().from(speciesTable).where(eq(speciesTable.id, id)).get();
  const path = species && (await speciesSoundFile(species.scientificName, file));
  if (!path) throw new HTTPError({ status: 404, headers: { 'cache-control': 'no-store' } });
  return serveFile(
    path,
    file.endsWith('.webp') ? 'image/webp' : 'audio/mp4',
    event.req.headers.get('range'),
    'private, max-age=31536000, immutable',
  );
});
