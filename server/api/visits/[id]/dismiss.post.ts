import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { dismissVisit } from '../../../utils/visit-actions';

// `from`, when given: only the birds suggested as that species, or left unnamed (`null`).
const bodySchema = z.object({ from: z.number().int().positive().nullable().optional() }).optional();

/** "Not a bird": the whole visit, or some of its birds. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.choiceInvalid'));

  if (!dismissVisit(await routeId(event), body?.from)) {
    throw httpError(event, 404, 'errors.visitNotFound');
  }
  return { ok: true };
});
