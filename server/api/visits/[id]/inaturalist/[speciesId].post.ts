import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import {
  inaturalistProjectsSchema,
  MAX_NOTE,
  MAX_PHOTOS,
  MAX_SOUND_SECONDS,
  TAXON_RANKS,
} from '../../../../../shared/utils/inaturalist';

const passageSchema = z
  .object({ start: z.number().nonnegative(), end: z.number() })
  // A tenth more: the ends are rounded.
  .refine(({ start, end }) => end > start && end - start <= MAX_SOUND_SECONDS + 0.1);

// How precisely to name the bird, the person's own note, the photos they chose, whether to add its sound (and which
// passage), and the projects to add the observation to.
const bodySchema = z
  .object({
    rank: z.enum(TAXON_RANKS).optional(),
    note: z.string().max(MAX_NOTE).optional(),
    photos: z
      .array(z.union([z.enum(['close', 'wide']), z.number().int().nonnegative()]))
      .min(1)
      .max(MAX_PHOTOS)
      .optional(),
    sound: z.union([z.boolean(), passageSchema]).optional(),
    projects: inaturalistProjectsSchema.optional(),
  })
  .optional();

/** Sends one species of a visit to iNaturalist, in the name of the connected account. */
export default defineHandler(async event => {
  const { user } = await requireAdmin(event);
  const id = await routeId(event);
  const body = await readValidatedBody(event, bodySchema);
  const sending = await sendToInaturalist(event, id, await routeId(event, 'speciesId'), user.id, body);
  return { ...(await inaturalistVisit(event, id)), ...sending };
});
