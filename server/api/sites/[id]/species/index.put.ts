import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { setSiteSpecies } from '../../../../utils/site-species';

const bodySchema = z.object({ speciesId: z.number().int(), allowed: z.boolean() });

export default defineHandler(async event => {
  await requireAdmin(event);

  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.choiceInvalid'));

  const { speciesId, allowed } = body;
  if (!setSiteSpecies(await routeId(event), speciesId, allowed)) {
    throw httpError(event, 404, 'errors.siteOrSpeciesNotFound');
  }
  return { ok: true };
});
