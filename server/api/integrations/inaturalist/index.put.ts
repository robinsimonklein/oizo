import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { GEOPRIVACIES } from '../../../../shared/utils/inaturalist';
import { integrationsStatus } from '../../../utils/integrations';
import { saveInaturalistSettings } from '../../../utils/integrations/inaturalist';

// What is absent stays unchanged: the credentials and the privacy of positions are saved apart.
const bodySchema = z.object({
  clientId: z.string().trim().min(1).max(200).optional(),
  clientSecret: z.string().trim().min(1).max(200).optional(),
  geoprivacy: z.enum(GEOPRIVACIES).optional(),
});

/** Saves the id and secret of the administrator's iNaturalist application, or how positions are shown there. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.inaturalistCredentials'));
  saveInaturalistSettings(body);
  return integrationsStatus(event);
});
