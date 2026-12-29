import { defineHandler, HTTPError } from 'nitro/h3';
import { relayFrigate } from '../../../utils/media';
import { shareCamera } from '../../../utils/share';
import { routeShare } from '../../../utils/share-route';

/** The current image of a site's camera, when its link shows it. */
export default defineHandler(async event => {
  const share = await routeShare(event);
  const camera = share && (await shareCamera(share));
  if (!camera) throw new HTTPError({ status: 404 });

  return relayFrigate(
    event,
    `api/${encodeURIComponent(camera.frigateName)}/latest.jpg?h=720`,
    'image/jpeg',
    'no-store',
  );
});
