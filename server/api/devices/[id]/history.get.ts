import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { HISTORY_HOURS } from '../../../../shared/utils/device';
import { deviceHistory, findDevice } from '../../../utils/devices';

const querySchema = z.object({
  hours: z.coerce
    .number()
    .refine(hours => HISTORY_HOURS.some(value => value === hours))
    .default(HISTORY_HOURS[0]),
});

/** A device's measures over the last `hours`: 1 (by default), 24 or 168. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const device = findDevice(await deviceRoute(event));
  if (!device) throw httpError(event, 404, 'errors.deviceNotFound');

  const { hours } = await getValidatedQuery(event, querySchema);
  return deviceHistory(device.id, hours);
});
