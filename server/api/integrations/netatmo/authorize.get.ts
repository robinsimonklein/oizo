import { netatmoAuthorizeUrl } from '../../../utils/integrations/netatmo';
import { authorizeHandler } from '../../../utils/integrations/oauth';
import { netatmoRedirectUri } from '../../../utils/integrations';

/** Sends the administrator to Netatmo, to sign in and grant access to their stations. */
export default authorizeHandler(event => netatmoAuthorizeUrl(netatmoRedirectUri(event)));
