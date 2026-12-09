import { defineHandler, getRouterParam } from 'nitro/h3';
import { dismissVisit } from '../../../utils/visit-actions';

/** "Not a bird". */
export default defineHandler(async event => {
  await requireSession(event);

  if (!dismissVisit(Number(getRouterParam(event, 'id')) || 0)) {
    throw httpError(event, 404, 'errors.visitNotFound');
  }
  return { ok: true };
});
