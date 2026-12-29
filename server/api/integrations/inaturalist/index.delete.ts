import { defineHandler } from 'nitro/h3';
import { disconnectInaturalist } from '../../../utils/integrations/inaturalist';
import { integrationsStatus } from '../../../utils/integrations';

/** Forgets the tokens: the credentials stay, to connect again. Observations already sent stay on iNaturalist. */
export default defineHandler(async event => {
  await requireAdmin(event);
  disconnectInaturalist();
  return integrationsStatus(event);
});
