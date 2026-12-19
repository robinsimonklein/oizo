import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { setFavorite } from '../../../utils/visit-actions';

const bodySchema = z.object({ favorite: z.boolean() });

export default defineHandler(async event => {
  await requireSession(event);

  const body = await readValidatedBody(event, bodySchema);

  const id = await routeId(event);
  const changed = visitChange(id);
  if (!setFavorite(id, body.favorite)) {
    throw httpError(event, 404, 'errors.visitNotFound');
  }
  changed();
  return { ok: true };
});
