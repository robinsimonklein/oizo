import { defineHandler, HTTPError } from 'nitro/h3';
import { relearnView } from '../../../utils/camera-view';

/** Forgets what the camera's clear view looks like: it is learned again from now on. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const camera = await useDrizzle().query.cameraTable.findFirst({ where: { id: await routeId(event) } });
  if (!camera) throw new HTTPError({ status: 404 });

  relearnView(camera.id);
  return { ok: true };
});
