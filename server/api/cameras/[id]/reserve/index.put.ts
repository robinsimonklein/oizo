import { defineHandler, readValidatedBody } from 'nitro/h3';
import { reserveZoneSchema } from '../../../../../shared/utils/reserve';
import { setReserveZone } from '../../../../utils/reserve';

/** Sets where the seeds are in the camera's image. The reserve is taken to be full. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const id = await routeId(event);
  const zone = await readValidatedBody(event, reserveZoneSchema, refusedAs(event, 'errors.reserveZoneInvalid'));
  const camera = await useDrizzle().query.cameraTable.findFirst({ where: { id } });
  if (!camera) throw httpError(event, 404, 'errors.reserveNotFound');

  setReserveZone(id, zone);
  return { ok: true };
});
