import { defineHandler, getRouterParam, HTTPError } from 'nitro/h3';

export default defineHandler(async event => {
  await requireSession(event);

  const camera = await useDrizzle().query.cameraTable.findFirst({
    where: { id: Number(getRouterParam(event, 'id')) || 0 },
  });
  if (!camera) throw new HTTPError({ status: 404 });

  return relayFrigate(
    event,
    `api/${encodeURIComponent(camera.frigateName)}/latest.jpg?h=720`,
    'image/jpeg',
    'no-store',
  );
});
