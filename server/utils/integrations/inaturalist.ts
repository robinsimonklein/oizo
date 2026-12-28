import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { DEFAULT_GEOPRIVACY, type Geoprivacy, pickTaxon } from '../../../shared/utils/inaturalist';
import type { InaturalistStatus } from '../../../shared/utils/integrations';
import type { Translate } from '../../../shared/utils/locale';
import { TranslatedError } from '../i18n';
import { readIntegration, storedError, storedErrorMessage, writeIntegration } from './store';

// iNaturalist (https://www.inaturalist.org/pages/api+reference): OAuth 2.0 authorization code grant. As for Netatmo,
// the administrator creates their own application on iNaturalist (which asks for an account of some standing) and
// pastes its id and secret here. The OAuth token then buys a short-lived token (a JWT, 24 hours) that the API takes.
// Nothing here sends by itself: an observation only leaves when a person asks for it (`server/utils/inaturalist.ts`),
// as iNaturalist's rules on machine-generated content require.

export const INATURALIST = 'inaturalist';
const SITE = 'https://www.inaturalist.org';
const API = 'https://api.inaturalist.org/v1';
const AGENT = 'Oizo';
// The authorization must come back within this time.
const STATE_TTL = 15 * 60 * 1000;
// Refreshed a little before it expires.
const EXPIRY_MARGIN = 60 * 1000;
// The API token lasts 24 hours: asked again after 20.
const API_TOKEN_TTL = 20 * 60 * 60 * 1000;

type InaturalistConfig = {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  /** Only when iNaturalist gives one: its access tokens usually do not expire. */
  refreshToken: string;
  /** Milliseconds; empty when the access token does not expire. */
  expiresAt: number;
  apiToken: string;
  apiTokenExpiresAt: number;
  login: string;
  geoprivacy: Geoprivacy;
  /** Pending authorization: the `state` sent to iNaturalist, and the redirect URI it must come back to. */
  state: string;
  stateExpiresAt: number;
  redirectUri: string;
};

const read = () => readIntegration<InaturalistConfig>(INATURALIST);
const write = (changes: Parameters<typeof writeIntegration<InaturalistConfig>>[1]) =>
  writeIntegration<InaturalistConfig>(INATURALIST, changes);

const NO_TOKENS = {
  accessToken: undefined,
  refreshToken: undefined,
  expiresAt: undefined,
  apiToken: undefined,
  apiTokenExpiresAt: undefined,
  login: undefined,
};

export const inaturalistConnected = () => !!read().config.accessToken;
export const inaturalistAccount = () => {
  const { config } = read();
  return {
    connected: !!config.accessToken,
    login: config.login ?? null,
    geoprivacy: config.geoprivacy ?? DEFAULT_GEOPRIVACY,
  };
};

/** What the settings show: never the secret nor the tokens. */
export const inaturalistStatus = (t: Translate, redirectUri: string): Omit<InaturalistStatus, 'observations'> => {
  const { config, connectedAt, lastError } = read();
  return {
    clientId: config.clientId ?? '',
    clientSecretSet: !!config.clientSecret,
    connected: !!config.accessToken,
    connectedAt: connectedAt?.toISOString() ?? null,
    login: config.login ?? null,
    geoprivacy: config.geoprivacy ?? DEFAULT_GEOPRIVACY,
    lastError: storedErrorMessage(lastError, t),
    redirectUri,
  };
};

/** Saves the application's credentials and the privacy of positions. Another application cannot use the tokens of the previous one: they are dropped. */
export const saveInaturalistSettings = (changes: {
  clientId?: string;
  clientSecret?: string;
  geoprivacy?: Geoprivacy;
}) => {
  const { config } = read();
  const otherApp = changes.clientId !== undefined && !!config.clientId && config.clientId !== changes.clientId;
  write({
    config: {
      ...(changes.clientId !== undefined && { clientId: changes.clientId }),
      ...(changes.clientSecret !== undefined && { clientSecret: changes.clientSecret }),
      ...(changes.geoprivacy !== undefined && { geoprivacy: changes.geoprivacy }),
      ...(otherApp && NO_TOKENS),
    },
    ...(otherApp && { connectedAt: null, lastError: null }),
  });
};

export const disconnectInaturalist = () => write({ config: NO_TOKENS, connectedAt: null, lastError: null });

/** The iNaturalist page where the person signs in and grants access. */
export const inaturalistAuthorizeUrl = (redirectUri: string) => {
  const { config } = read();
  if (!config.clientId || !config.clientSecret) throw new TranslatedError('errors.inaturalistCredentials');

  const state = randomBytes(24).toString('base64url');
  write({ config: { state, stateExpiresAt: Date.now() + STATE_TTL, redirectUri } });
  const url = new URL(`${SITE}/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'write',
    state,
  }).toString();
  return url.toString();
};

// Every field may be missing: an answer without a token is an error, said by `error` when iNaturalist gives one.
const tokenAnswerSchema = z
  .object({
    access_token: z.string(),
    refresh_token: z.string().nullable(),
    expires_in: z.number().nullable(),
    error: z.string(),
    error_description: z.string(),
  })
  .partial();

const requestTokens = async (body: Record<string, string>) => {
  const response = await fetch(`${SITE}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', 'user-agent': AGENT },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = tokenAnswerSchema.catch({}).parse(await response.json().catch(() => null));
  if (!response.ok || !answer.access_token) {
    // The grant is revoked or expired: only a new authorization helps.
    if (answer.error === 'invalid_grant') throw new TranslatedError('errors.inaturalistReconnect');
    throw new TranslatedError('errors.inaturalistApi', {
      status: response.status,
      message: answer.error_description ?? answer.error ?? '',
    });
  }
  return {
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token ?? undefined,
    expiresAt: answer.expires_in ? Date.now() + answer.expires_in * 1000 : undefined,
    // The API token of the previous access token is not this one's.
    apiToken: undefined,
    apiTokenExpiresAt: undefined,
  };
};

/** Back from iNaturalist: checks the `state`, exchanges the code for a token, then reads whose account it is. */
export const connectInaturalist = async (query: { code?: string; state?: string; error?: string }) => {
  const { config } = read();
  const pending = config.state && config.stateExpiresAt && config.stateExpiresAt > Date.now();
  if (!pending || !query.state || query.state !== config.state) throw new TranslatedError('errors.inaturalistState');
  write({ config: { state: undefined, stateExpiresAt: undefined, redirectUri: undefined } });
  if (query.error || !query.code) throw new TranslatedError('errors.inaturalistDenied');

  const tokens = await requestTokens({
    grant_type: 'authorization_code',
    client_id: config.clientId!,
    client_secret: config.clientSecret!,
    code: query.code,
    redirect_uri: config.redirectUri!,
  });
  write({ config: tokens, connectedAt: new Date(), lastError: null });

  const me = await inaturalistApi('GET', 'users/me', z.object({ results: z.array(z.object({ login: z.string() })) }));
  write({ config: { login: me.results[0]?.login } });
};

/** The connection is over: said in the settings, until a new authorization. */
const dropConnection = (error: unknown) =>
  write({ config: NO_TOKENS, connectedAt: null, lastError: storedError(error) });

const accessToken = async () => {
  const { config } = read();
  if (!config.accessToken) throw new TranslatedError('errors.inaturalistNotConnected');
  if (!config.expiresAt || config.expiresAt - EXPIRY_MARGIN > Date.now()) return config.accessToken;
  if (!config.refreshToken) {
    const error = new TranslatedError('errors.inaturalistReconnect');
    dropConnection(error);
    throw error;
  }
  try {
    const tokens = await requestTokens({
      grant_type: 'refresh_token',
      refresh_token: config.refreshToken,
      client_id: config.clientId ?? '',
      client_secret: config.clientSecret ?? '',
    });
    // iNaturalist may keep the same refresh token: an absent one must not erase it.
    write({ config: { ...tokens, refreshToken: tokens.refreshToken ?? config.refreshToken }, lastError: null });
    return tokens.accessToken;
  } catch (error) {
    if (error instanceof TranslatedError && error.key === 'errors.inaturalistReconnect') dropConnection(error);
    throw error;
  }
};

/** The token the API takes, bought with the OAuth one and kept until it nears its end. */
const apiToken = async (fresh = false) => {
  const { config } = read();
  if (!fresh && config.apiToken && (config.apiTokenExpiresAt ?? 0) > Date.now()) return config.apiToken;

  const response = await fetch(`${SITE}/users/api_token`, {
    headers: { authorization: `Bearer ${await accessToken()}`, accept: 'application/json', 'user-agent': AGENT },
    signal: AbortSignal.timeout(30_000),
  });
  const answer = z.object({ api_token: z.string() }).safeParse(await response.json().catch(() => null));
  if (!response.ok || !answer.success) {
    // iNaturalist no longer knows the access token: the application's access was revoked there.
    const error =
      response.status === 401
        ? new TranslatedError('errors.inaturalistReconnect')
        : new TranslatedError('errors.inaturalistApi', { status: response.status, message: '' });
    if (response.status === 401) dropConnection(error);
    throw error;
  }
  write({ config: { apiToken: answer.data.api_token, apiTokenExpiresAt: Date.now() + API_TOKEN_TTL } });
  return answer.data.api_token;
};

const errorAnswerSchema = z.object({ error: z.unknown().optional() }).partial();

/**
 * A call to iNaturalist's API, with a valid API token, asked again once if iNaturalist refuses it. The answer must
 * match `schema`. `body` is sent as JSON, or as it is for a form (a photo).
 */
export const inaturalistApi = async <S extends z.ZodType>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  schema: S,
  body?: Record<string, unknown> | FormData,
): Promise<z.infer<S>> => {
  const call = async (token: string) =>
    fetch(`${API}/${path}`, {
      method,
      headers: {
        authorization: token,
        accept: 'application/json',
        'user-agent': AGENT,
        ...(body && !(body instanceof FormData) && { 'content-type': 'application/json' }),
      },
      body: body instanceof FormData ? body : body && JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

  let response = await call(await apiToken());
  if (response.status === 401) response = await call(await apiToken(true));
  const answer: unknown = await response.json().catch(() => null);
  const parsed = schema.safeParse(answer);
  if (!response.ok || !parsed.success) {
    const said = errorAnswerSchema.safeParse(answer);
    const detail = said.success && said.data.error !== undefined ? JSON.stringify(said.data.error).slice(0, 200) : '';
    const error = new TranslatedError('errors.inaturalistApi', {
      status: response.status,
      message: detail || (response.ok ? 'unexpected answer' : ''),
    });
    write({ lastError: storedError(error) });
    throw error;
  }
  if (read().lastError) write({ lastError: null });
  return parsed.data;
};

const taxaSchema = z.object({
  results: z.array(
    z.object({
      id: z.number(),
      name: z.string().optional(),
      rank: z.string().optional(),
      is_active: z.boolean().optional(),
      iconic_taxon_name: z.string().nullish(),
    }),
  ),
});

/** iNaturalist's taxon for a species, by its scientific name. Nothing when iNaturalist names it otherwise. */
export const inaturalistTaxon = async (scientificName: string) => {
  const query = new URLSearchParams({ q: scientificName, rank: 'species', is_active: 'true', per_page: '10' });
  const { results } = await inaturalistApi('GET', `taxa?${query}`, taxaSchema);
  return pickTaxon(scientificName, results);
};

const createdSchema = z.object({ id: z.number() });

/** Creates an observation with its photo. Without the photo it would say nothing: it is taken back. */
export const createInaturalistObservation = async (
  observation: { observation: Record<string, unknown> },
  photo: Uint8Array<ArrayBuffer>,
) => {
  const { id } = await inaturalistApi('POST', 'observations', createdSchema, observation);
  try {
    const form = new FormData();
    form.set('observation_photo[observation_id]', String(id));
    form.set('file', new Blob([photo], { type: 'image/jpeg' }), 'bird.jpg');
    await inaturalistApi('POST', 'observation_photos', z.unknown(), form);
  } catch (error) {
    await deleteInaturalistObservation(id).catch(() => {});
    throw error;
  }
  return id;
};

/**
 * Adds a sound to an observation already sent. Its failure leaves the observation as it is: it stands on its photo.
 */
export const addInaturalistSound = async (observationId: number, sound: Uint8Array<ArrayBuffer>) => {
  const form = new FormData();
  form.set('observation_sound[observation_id]', String(observationId));
  form.set('file', new Blob([sound], { type: 'audio/mp4' }), 'bird.m4a');
  await inaturalistApi('POST', 'observation_sounds', z.unknown(), form);
};

/** Removes an observation from iNaturalist. One already gone there counts as removed. */
export const deleteInaturalistObservation = async (id: number) => {
  try {
    await inaturalistApi('DELETE', `observations/${id}`, z.unknown());
  } catch (error) {
    if (error instanceof TranslatedError && error.params?.status === 404) return;
    throw error;
  }
};
