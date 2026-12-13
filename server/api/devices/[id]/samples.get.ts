import { defineHandler, getQuery, getRouterParam } from 'nitro/h3';
import { HISTORY_HOURS } from '../../../../shared/utils/device';
import { deviceSamples, findDevice } from '../../../utils/devices';

/** A device's history over the last `hours`: 1 (by default), 24 or 168. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const device = findDevice(getRouterParam(event, 'id') ?? '');
  if (!device) throw httpError(event, 404, 'errors.deviceNotFound');

  const asked = Number(getQuery(event).hours);
  const hours = HISTORY_HOURS.find(value => value === asked) ?? HISTORY_HOURS[0];
  return deviceSamples(device.id, hours);
});
