import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { GEOPRIVACIES, inaturalistProjectsSchema } from '../../../../shared/utils/inaturalist';
import { saveInaturalistSettings } from '../../../utils/integrations/inaturalist';
import { integrationsStatus } from '../../../utils/integrations';

// What is absent stays unchanged: the credentials, the privacy of positions, the default projects are saved apart.
const bodySchema = z.object({
  clientId: z.string().trim().min(1).max(200).optional(),
  clientSecret: z.string().trim().min(1).max(200).optional(),
  geoprivacy: z.enum(GEOPRIVACIES).optional(),
  projects: inaturalistProjectsSchema.optional(),
});

/** Saves the id and secret of the administrator's iNaturalist application, how positions are shown there, or the default projects. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.inaturalistCredentials'));
  saveInaturalistSettings(body);
  return integrationsStatus(event);
});
