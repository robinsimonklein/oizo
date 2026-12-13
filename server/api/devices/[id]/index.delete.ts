import { defineHandler, getRouterParam } from 'nitro/h3';
import { deleteDevice, findDevice } from '../../../utils/devices';

/** Forgets a device that no longer reports, with its history. The built-in ones cannot be forgotten. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const device = findDevice(getRouterParam(event, 'id') ?? '');
  if (!device) throw httpError(event, 404, 'errors.deviceNotFound');
  if (device.kind !== 'agent') throw httpError(event, 400, 'errors.deviceBuiltIn');

  deleteDevice(device.id);
  return { ok: true };
});
