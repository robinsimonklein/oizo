import { connectInaturalist, INATURALIST } from '../../../utils/integrations/inaturalist';
import { callbackHandler } from '../../../utils/integrations/oauth';

/** Back from iNaturalist: the outcome is shown on the service's page. */
export default callbackHandler(INATURALIST, connectInaturalist);
