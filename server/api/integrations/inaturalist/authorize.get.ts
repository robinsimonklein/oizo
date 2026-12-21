import { defineHandler, redirect } from 'nitro/h3';
import { inaturalistRedirectUri } from '../../../utils/integrations';
import { inaturalistAuthorizeUrl } from '../../../utils/integrations/inaturalist';

/** Sends the administrator to iNaturalist, to sign in and let Oizo send observations as them. */
export default defineHandler(async event => {
  await requireAdmin(event);
  try {
    return redirect(inaturalistAuthorizeUrl(inaturalistRedirectUri(event)));
  } catch (error) {
    throw httpError(event, 400, error instanceof TranslatedError ? error.key : 'common.error');
  }
});
