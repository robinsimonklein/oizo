import { defineHandler, getRouterParam, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { mergeVisits } from '../../../utils/visit-actions';

const bodySchema = z.object({ otherId: z.number().int().positive() });

/** Merges visit `otherId` (same site) into this one. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw new HTTPError({ status: 400 });

  if (!mergeVisits(Number(getRouterParam(event, 'id')) || 0, body.data.otherId)) {
    throw httpError(event, 409, 'errors.cannotMerge');
  }
  return { ok: true };
});
