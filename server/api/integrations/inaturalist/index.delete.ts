import { defineHandler } from 'nitro/h3';
import { integrationsStatus } from '../../../utils/integrations';
import { disconnectInaturalist } from '../../../utils/integrations/inaturalist';

/** Forgets the tokens: the credentials stay, to connect again. Observations already sent stay on iNaturalist. */
export default defineHandler(async event => {
  await requireAdmin(event);
  disconnectInaturalist();
  return integrationsStatus(event);
});
