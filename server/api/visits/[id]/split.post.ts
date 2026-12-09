import { defineHandler, getRouterParam, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { splitVisit } from '../../../utils/visit-actions';

const bodySchema = z.object({ detectionId: z.string().min(1) });

/** Splits the visit before a detection: that one and the following ones form a new visit. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw new HTTPError({ status: 400 });

  const id = splitVisit(Number(getRouterParam(event, 'id')) || 0, body.data.detectionId);
  if (id === undefined) throw httpError(event, 409, 'errors.cannotSplit');
  return { id };
});
