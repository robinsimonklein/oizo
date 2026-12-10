import { defineHandler } from 'nitro/h3';
import { integrationsStatus } from '../../../utils/integrations';
import { disconnectNetatmo } from '../../../utils/integrations/netatmo';

/** Forgets the tokens: the credentials stay, to connect again. */
export default defineHandler(async event => {
  await requireAdmin(event);
  disconnectNetatmo();
  return integrationsStatus(event);
});
