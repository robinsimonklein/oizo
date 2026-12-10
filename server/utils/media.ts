import { HTTPError, type H3Event } from 'nitro/h3';
import { frigateEndpoint } from './frigate';
import { httpError } from './i18n';
import { getSettings } from './settings';

/**
 * Relays a Frigate media: its API has no authentication and is not reachable by the browser. The content type is the
 * one the caller expects, never Frigate's: an unexpected `text/html` would otherwise run on the application's origin.
 */
export const relayFrigate = async (event: H3Event, path: string, contentType: string, cacheControl: string) => {
  const { frigateUrl } = getSettings();
  if (!frigateUrl) throw httpError(event, 503, 'errors.frigateNotConfigured');

  const response = await fetch(frigateEndpoint(frigateUrl, path), {
    signal: AbortSignal.timeout(30_000),
  }).catch(() => {
    throw httpError(event, 502, 'errors.frigateTimeout');
  });
  // Beyond Frigate's retention, the media no longer exists.
  if (!response.ok) throw new HTTPError({ status: response.status === 404 ? 404 : 502 });

  return new Response(response.body, {
    headers: {
      'content-type': contentType,
      'cache-control': cacheControl,
    },
  });
};
