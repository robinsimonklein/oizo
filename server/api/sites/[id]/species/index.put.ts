import { defineHandler, getRouterParam, readBody } from 'nitro/h3';
import { z } from 'zod';
import { setSiteSpecies } from '../../../../utils/site-species';

const bodySchema = z.object({ speciesId: z.number().int(), allowed: z.boolean() });

export default defineHandler(async event => {
  await requireAdmin(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.choiceInvalid');

  const { speciesId, allowed } = body.data;
  if (!setSiteSpecies(Number(getRouterParam(event, 'id')) || 0, speciesId, allowed)) {
    throw httpError(event, 404, 'errors.siteOrSpeciesNotFound');
  }
  return { ok: true };
});
