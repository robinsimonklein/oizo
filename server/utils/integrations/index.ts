import { getRequestURL, type H3Event } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';
import type { Integrations } from '../../../shared/utils/integrations';
import { translatorFor } from '../i18n';
import { inaturalistStatus } from './inaturalist';
import { netatmoStatus } from './netatmo';

/**
 * The address Oizo is reached at: `OIZO_AUTH_URL` when set, otherwise that of the request (behind a proxy, from its
 * `X-Forwarded-*` headers, as better-auth does).
 */
export const publicOrigin = (event: H3Event) => {
  const { authUrl } = useRuntimeConfig();
  if (authUrl) return new URL(String(authUrl)).origin;
  return getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin;
};

export const netatmoRedirectUri = (event: H3Event) => `${publicOrigin(event)}/api/integrations/netatmo/callback`;

export const inaturalistRedirectUri = (event: H3Event) =>
  `${publicOrigin(event)}/api/integrations/inaturalist/callback`;

/** Every integration of the settings' Integrations tab. */
export const integrationsStatus = (event: H3Event): Integrations => ({
  netatmo: netatmoStatus(translatorFor(event), netatmoRedirectUri(event)),
  inaturalist: inaturalistStatus(translatorFor(event), inaturalistRedirectUri(event)),
});
