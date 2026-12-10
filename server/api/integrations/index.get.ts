import { defineHandler } from 'nitro/h3';
import { integrationsStatus } from '../../utils/integrations';

export default defineHandler(async event => {
  await requireAdmin(event);
  return integrationsStatus(event);
});
