import { defineHandler, getRouterParam, readBody } from 'nitro/h3';
import { z } from 'zod';
import { dismissVisit } from '../../../utils/visit-actions';

// `from`, when given: only the birds suggested as that species, or left unnamed (`null`).
const bodySchema = z.object({ from: z.number().int().positive().nullable().optional() }).optional();

/** "Not a bird": the whole visit, or some of its birds. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event).catch(() => undefined));
  if (!body.success) throw httpError(event, 400, 'errors.choiceInvalid');

  if (!dismissVisit(Number(getRouterParam(event, 'id')) || 0, body.data?.from)) {
    throw httpError(event, 404, 'errors.visitNotFound');
  }
  return { ok: true };
});
