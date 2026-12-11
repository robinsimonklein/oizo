import { defineHandler, getRouterParam, readBody } from 'nitro/h3';
import { z } from 'zod';

// `from`: the birds suggested as that species, or left unnamed (`null`).
const bodySchema = z.object({ speciesId: z.number().int().positive(), from: z.number().int().positive().nullable() });

export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.speciesMissing');

  const done = await reviewVisit(Number(getRouterParam(event, 'id')) || 0, body.data.from, body.data.speciesId);
  if (!done) throw httpError(event, 404, 'errors.visitOrSpeciesNotFound');
  return { ok: true };
});
