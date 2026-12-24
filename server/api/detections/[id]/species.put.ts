import { defineHandler, getRouterParam, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';

const bodySchema = z.object({ speciesId: z.number().int().positive() });

/** Sets one detection's species by hand. Returns the visit it ends up in: that of its species. */
export default defineHandler(async event => {
  const { user } = await requireSession(event);

  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.speciesMissing'));

  const id = getRouterParam(event, 'id') ?? '';
  const changed = detectionChange(id);
  const done = await reviewDetection(id, body.speciesId, user.id);
  if (!done) throw httpError(event, 404, 'errors.detectionOrSpeciesNotFound');
  changed();
  return done;
});
