import { assertBodySize, defineHandler, HTTPError } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { isBodyLimitExempt, isCrossOrigin, MAX_BODY_SIZE } from '../utils/request-guard';

/** API requests: refuses cross-origin writes and bounds request bodies before any handler reads them. */
export default defineHandler(event => {
  const { pathname } = event.url;
  if (!pathname.startsWith('/api/')) return;
  const method = event.req.method.toUpperCase();

  // better-auth runs its own origin check on its routes.
  if (
    !pathname.startsWith('/api/auth/') &&
    isCrossOrigin(method, event.req.headers, String(useRuntimeConfig().authUrl ?? ''))
  )
    throw new HTTPError({ status: 403, message: 'Cross-origin request refused.' });

  if (!isBodyLimitExempt(method, pathname)) assertBodySize(event, MAX_BODY_SIZE);
});
