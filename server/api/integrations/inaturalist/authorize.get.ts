import { inaturalistAuthorizeUrl } from '../../../utils/integrations/inaturalist';
import { authorizeHandler } from '../../../utils/integrations/oauth';
import { inaturalistRedirectUri } from '../../../utils/integrations';

/** Sends the administrator to iNaturalist, to sign in and let Oizo send observations as them. */
export default authorizeHandler(event => inaturalistAuthorizeUrl(inaturalistRedirectUri(event)));
