import { netatmoRedirectUri } from '../../../utils/integrations';
import { netatmoAuthorizeUrl } from '../../../utils/integrations/netatmo';
import { authorizeHandler } from '../../../utils/integrations/oauth';

/** Sends the administrator to Netatmo, to sign in and grant access to their stations. */
export default authorizeHandler(event => netatmoAuthorizeUrl(netatmoRedirectUri(event)));
