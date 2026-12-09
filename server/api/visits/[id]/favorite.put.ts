import { defineHandler, getRouterParam, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { setFavorite } from '../../../utils/visit-actions';

const bodySchema = z.object({ favorite: z.boolean() });

export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw new HTTPError({ status: 400 });

  if (!setFavorite(Number(getRouterParam(event, 'id')) || 0, body.data.favorite)) {
    throw httpError(event, 404, 'errors.visitNotFound');
  }
  return { ok: true };
});
