import { defineHandler, readBody } from 'nitro/h3';
import { z } from 'zod';
import { integrationsStatus } from '../../../utils/integrations';
import { saveNetatmoCredentials } from '../../../utils/integrations/netatmo';

// An absent secret stays unchanged.
const bodySchema = z.object({
  clientId: z.string().trim().min(1).max(200),
  clientSecret: z.string().trim().min(1).max(200).optional(),
});

/** Saves the client id and secret of the person's Netatmo app. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.netatmoCredentials');
  saveNetatmoCredentials(body.data);
  return integrationsStatus(event);
});
