import { connectNetatmo, NETATMO } from '../../../utils/integrations/netatmo';
import { callbackHandler } from '../../../utils/integrations/oauth';

/** Back from Netatmo: the outcome is shown on the service's page. */
export default callbackHandler(NETATMO, connectNetatmo);
