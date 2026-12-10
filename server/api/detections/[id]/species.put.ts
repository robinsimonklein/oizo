import { defineHandler, getRouterParam, readBody } from 'nitro/h3';
import { z } from 'zod';

const bodySchema = z.object({ speciesId: z.number().int().positive() });

/** Sets one detection's species by hand. Returns the visit it ends up in: that of its species. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.speciesMissing');

  const done = await reviewDetection(getRouterParam(event, 'id') ?? '', body.data.speciesId);
  if (!done) throw httpError(event, 404, 'errors.detectionOrSpeciesNotFound');
  return done;
});
