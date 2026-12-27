import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';
import { serveSceneImage } from '../../../utils/detection-media';

/** A detection's bird in its surroundings, for the cards of the latest visits. */
export default defineHandler(async event => {
  await requireSession(event);

  const detection = await useDrizzle().query.detectionTable.findFirst({
    where: { id: getRouterParam(event, 'id') ?? '' },
  });
  if (!detection) throw new HTTPError({ status: 404 });

  return serveSceneImage(detection);
});
