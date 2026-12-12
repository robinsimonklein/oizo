import { defineHandler, HTTPError } from 'nitro/h3';

export default defineHandler(async event => {
  await requireSession(event);

  const camera = await useDrizzle().query.cameraTable.findFirst({
    where: { id: await routeId(event) },
  });
  if (!camera) throw new HTTPError({ status: 404 });

  return relayFrigate(
    event,
    `api/${encodeURIComponent(camera.frigateName)}/latest.jpg?h=720`,
    'image/jpeg',
    'no-store',
  );
});
