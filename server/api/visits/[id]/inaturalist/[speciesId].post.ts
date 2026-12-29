import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { inaturalistProjectsSchema } from '../../../../../shared/utils/inaturalist';

// Whether to add the passage where the sound model heard the species: only when the person left it checked. And the
// projects to add the observation to.
const bodySchema = z
  .object({ sound: z.boolean().optional(), projects: inaturalistProjectsSchema.optional() })
  .optional();

/** Sends one species of a visit to iNaturalist, in the name of the connected account. */
export default defineHandler(async event => {
  const { user } = await requireAdmin(event);
  const id = await routeId(event);
  const body = await readValidatedBody(event, bodySchema);
  const sending = await sendToInaturalist(event, id, await routeId(event, 'speciesId'), user.id, body);
  return { ...(await inaturalistVisit(event, id)), ...sending };
});
