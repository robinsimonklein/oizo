import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';

// `from`: the birds suggested as that species, or left unnamed (`null`). `all`: those already set by hand too.
const bodySchema = z.object({
  speciesId: z.number().int().positive(),
  from: z.number().int().positive().nullable(),
  all: z.boolean().optional(),
});

/** Sets by hand the species of a visit's birds. Returns the visit they are in afterwards: it may have joined a neighbor. */
export default defineHandler(async event => {
  const { user } = await requireSession(event);

  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.speciesMissing'));

  const id = await routeId(event);
  const changed = visitChange(id);
  const done = await reviewVisit(id, body.from, body.speciesId, { all: body.all, userId: user.id });
  if (!done) throw httpError(event, 404, 'errors.visitOrSpeciesNotFound');
  changed();
  return { ok: true, visitId: done.visitId };
});
