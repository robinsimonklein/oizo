import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { saveNetatmoCredentials } from '../../../utils/integrations/netatmo';
import { integrationsStatus } from '../../../utils/integrations';

// An absent secret stays unchanged.
const bodySchema = z.object({
  clientId: z.string().trim().min(1).max(200),
  clientSecret: z.string().trim().min(1).max(200).optional(),
});

/** Saves the client id and secret of the person's Netatmo app. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.netatmoCredentials'));
  saveNetatmoCredentials(body);
  return integrationsStatus(event);
});
