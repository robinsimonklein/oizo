import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Translate } from '../../../shared/utils/locale';
import type { NetatmoStatus } from '../../../shared/utils/integrations';
import { TranslatedError } from '../i18n';
import { readIntegration, storedError, storedErrorMessage, writeIntegration } from './store';

// Netatmo Connect (https://dev.netatmo.com/apidocumentation/oauth): OAuth 2.0 authorization code grant. The person
// creates their own app on dev.netatmo.com and pastes its client id and secret here: Oizo is self-hosted, it has no
// app of its own. Refresh tokens rotate: each refresh invalidates the previous one, the new one is saved at once.

export const NETATMO = 'netatmo';
const API = 'https://api.netatmo.com';
const SCOPE = 'read_station';
// The authorization must come back within this time.
const STATE_TTL = 15 * 60 * 1000;
// Refreshed a little before it expires.
const EXPIRY_MARGIN = 60 * 1000;
// Netatmo API error codes meaning the access token is no longer valid (2: invalid, 3: expired).
const TOKEN_ERRORS = [2, 3];

type NetatmoConfig = {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  refreshToken: string;
  /** Milliseconds. */
  expiresAt: number;
  /** Pending authorization: the `state` sent to Netatmo, and the redirect URI it must come back to. */
  state: string;
  stateExpiresAt: number;
  redirectUri: string;
};

const read = () => readIntegration<NetatmoConfig>(NETATMO);

/** What the settings show: never the secret nor the tokens. */
export const netatmoStatus = (t: Translate, redirectUri: string): Omit<NetatmoStatus, 'stations'> => {
  const { config, connectedAt, lastError } = read();
  return {
    clientId: config.clientId ?? '',
    clientSecretSet: !!config.clientSecret,
    connected: !!config.refreshToken,
    connectedAt: connectedAt?.toISOString() ?? null,
    lastError: storedErrorMessage(lastError, t),
    redirectUri,
  };
};

/** Saves the app's credentials. Another app (client id) cannot use the tokens of the previous one: they are dropped. */
export const saveNetatmoCredentials = ({ clientId, clientSecret }: { clientId: string; clientSecret?: string }) => {
  const { config } = read();
  const otherApp = !!config.clientId && config.clientId !== clientId;
  writeIntegration<NetatmoConfig>(NETATMO, {
    config: {
      clientId,
      ...(clientSecret !== undefined && { clientSecret }),
      ...(otherApp && { accessToken: undefined, refreshToken: undefined, expiresAt: undefined }),
    },
    ...(otherApp && { connectedAt: null, lastError: null }),
  });
};

export const disconnectNetatmo = () =>
  writeIntegration<NetatmoConfig>(NETATMO, {
    config: { accessToken: undefined, refreshToken: undefined, expiresAt: undefined },
    connectedAt: null,
    lastError: null,
  });

/** The Netatmo page where the person signs in and grants access. */
export const netatmoAuthorizeUrl = (redirectUri: string) => {
  const { config } = read();
  if (!config.clientId || !config.clientSecret) throw new TranslatedError('errors.netatmoCredentials');

  const state = randomBytes(24).toString('base64url');
  writeIntegration<NetatmoConfig>(NETATMO, {
    config: { state, stateExpiresAt: Date.now() + STATE_TTL, redirectUri },
  });
  const url = new URL(`${API}/oauth2/authorize`);
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: redirectUri, scope: SCOPE, state })
    .toString()
    // Netatmo expects spaces between scopes as `%20`.
    .replaceAll('+', '%20');
  return url.toString();
};

// Every field may be missing: an answer without tokens is an error, said by `error` when Netatmo gives one.
const tokenAnswerSchema = z
  .object({
    access_token: z.string(),
    refresh_token: z.string(),
    expires_in: z.number(),
    error: z.string(),
  })
  .partial();
const apiAnswerSchema = z.object({
  body: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).partial().optional(),
});

const requestTokens = async (body: Record<string, string>) => {
  const response = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = tokenAnswerSchema.catch({}).parse(await response.json().catch(() => null));
  if (!response.ok || !answer.access_token || !answer.refresh_token) {
    // The refresh token is revoked or expired: only a new authorization helps.
    if (answer.error === 'invalid_grant') throw new TranslatedError('errors.netatmoReconnect');
    throw new TranslatedError('errors.netatmoApi', { status: response.status, message: answer.error ?? '' });
  }
  return {
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token,
    expiresAt: Date.now() + (answer.expires_in ?? 10_800) * 1000,
  };
};

/** Back from Netatmo: checks the `state`, then exchanges the code for tokens. */
export const connectNetatmo = async (query: { code?: string; state?: string; error?: string }) => {
  const { config } = read();
  const pending = config.state && config.stateExpiresAt && config.stateExpiresAt > Date.now();
  const clear = { state: undefined, stateExpiresAt: undefined, redirectUri: undefined };
  if (!pending || !query.state || query.state !== config.state) throw new TranslatedError('errors.netatmoState');
  writeIntegration<NetatmoConfig>(NETATMO, { config: clear });
  if (query.error || !query.code) throw new TranslatedError('errors.netatmoDenied');

  const tokens = await requestTokens({
    grant_type: 'authorization_code',
    client_id: config.clientId!,
    client_secret: config.clientSecret!,
    code: query.code,
    redirect_uri: config.redirectUri!,
    scope: SCOPE,
  });
  writeIntegration<NetatmoConfig>(NETATMO, { config: tokens, connectedAt: new Date(), lastError: null });
};

// A single refresh at a time: two in parallel would each invalidate the other's refresh token.
let refreshing: Promise<string> | undefined;

const refresh = () =>
  (refreshing ??= (async () => {
    const { config } = read();
    if (!config.refreshToken) throw new TranslatedError('errors.netatmoNotConnected');
    try {
      const tokens = await requestTokens({
        grant_type: 'refresh_token',
        refresh_token: config.refreshToken,
        client_id: config.clientId ?? '',
        client_secret: config.clientSecret ?? '',
      });
      writeIntegration<NetatmoConfig>(NETATMO, { config: tokens, lastError: null });
      return tokens.accessToken;
    } catch (error) {
      // Without a valid refresh token, the connection is over: say so rather than retrying every 10 minutes.
      if (error instanceof TranslatedError && error.key === 'errors.netatmoReconnect')
        writeIntegration<NetatmoConfig>(NETATMO, {
          config: { accessToken: undefined, refreshToken: undefined, expiresAt: undefined },
          connectedAt: null,
          lastError: storedError(error),
        });
      throw error;
    }
  })().finally(() => (refreshing = undefined)));

const accessToken = async () => {
  const { config } = read();
  if (!config.refreshToken) throw new TranslatedError('errors.netatmoNotConnected');
  if (config.accessToken && (config.expiresAt ?? 0) - EXPIRY_MARGIN > Date.now()) return config.accessToken;
  return refresh();
};

/**
 * A call to the Netatmo API (`/api/…`), with a fresh token, refreshed once more if Netatmo refuses it. Its `body` must
 * match `schema`.
 */
export const netatmoGet = async <S extends z.ZodType>(
  path: string,
  schema: S,
  params: Record<string, string> = {},
): Promise<z.infer<S>> => {
  const call = async (token: string) => {
    const url = new URL(`${API}/api/${path}`);
    url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    const answer = apiAnswerSchema.catch({ body: undefined }).parse(await response.json().catch(() => null));
    return { response, answer };
  };

  let { response, answer } = await call(await accessToken());
  if (!response.ok && TOKEN_ERRORS.includes(answer.error?.code ?? -1))
    ({ response, answer } = await call(await refresh()));
  const body = schema.safeParse(answer.body);
  if (!response.ok || answer.body === undefined || !body.success) {
    const error = new TranslatedError('errors.netatmoApi', {
      status: response.status,
      message: answer.error?.message ?? (response.ok && answer.body !== undefined ? 'unexpected answer' : ''),
    });
    writeIntegration<NetatmoConfig>(NETATMO, { lastError: storedError(error) });
    throw error;
  }
  if (read().lastError) writeIntegration<NetatmoConfig>(NETATMO, { lastError: null });
  return body.data;
};

/** For tests: forgets a refresh in progress. */
export const resetNetatmoRefresh = () => {
  refreshing = undefined;
};
