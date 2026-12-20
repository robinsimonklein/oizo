import { defineHandler } from 'nitro/h3';
import { removeReserve } from '../../../../utils/reserve';

/** Stops watching the camera's seed reserve. */
export default defineHandler(async event => {
  await requireAdmin(event);
  removeReserve(await routeId(event));
  return { ok: true };
});
