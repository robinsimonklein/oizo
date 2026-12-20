import { defineHandler } from 'nitro/h3';
import { refillReserve } from '../../../../utils/reserve';

/** "I refilled it": whoever of the household did can say so. */
export default defineHandler(async event => {
  await requireSession(event);
  if (!refillReserve(await routeId(event))) throw httpError(event, 404, 'errors.reserveNotFound');
  return { ok: true };
});
