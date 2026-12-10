import { defineHandler, redirect } from 'nitro/h3';
import { netatmoRedirectUri } from '../../../utils/integrations';
import { netatmoAuthorizeUrl } from '../../../utils/integrations/netatmo';

/** Sends the administrator to Netatmo, to sign in and grant access to their stations. */
export default defineHandler(async event => {
  await requireAdmin(event);
  try {
    return redirect(netatmoAuthorizeUrl(netatmoRedirectUri(event)));
  } catch (error) {
    throw httpError(event, 400, error instanceof TranslatedError ? error.key : 'common.error');
  }
});
