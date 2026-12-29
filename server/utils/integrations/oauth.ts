import { randomBytes } from 'node:crypto';
import { defineHandler, getValidatedQuery, redirect } from 'nitro/h3';
import { z } from 'zod';
import { errorMessage, httpError, TranslatedError, translatorFor } from '../i18n';
import { requireAdmin } from '../session';
import { readIntegration, writeIntegration } from './store';

// What the services connected with OAuth 2.0's authorization code grant share (Netatmo, iNaturalist): the `state` that
// ties the way back to the way out, the two routes of that round trip, and the refreshes made one at a time.

/** A pending authorization: the `state` sent to the service, and the redirect URI it must come back to. */
export type PendingAuthorization = { state: string; stateExpiresAt: number; redirectUri: string };

// The authorization must come back within this time.
const STATE_TTL = 15 * 60 * 1000;

/** Opens an authorization of `service`, and gives the `state` to send with it. */
export const beginAuthorization = (service: string, redirectUri: string) => {
  const state = randomBytes(24).toString('base64url');
  writeIntegration<PendingAuthorization>(service, {
    config: { state, stateExpiresAt: Date.now() + STATE_TTL, redirectUri },
  });
  return state;
};

/** What a service sends back with the person. */
export type CallbackQuery = { code?: string; state?: string; error?: string };

/**
 * Back from `service`: checks the `state`, which serves once, and gives the code to exchange with the redirect URI it
 * was asked for. Throws `errors.state` for a state that is not the pending one, `errors.denied` without a code.
 */
export const endAuthorization = (service: string, query: CallbackQuery, errors: { state: string; denied: string }) => {
  const { config } = readIntegration<PendingAuthorization>(service);
  const pending = config.state && config.stateExpiresAt && config.stateExpiresAt > Date.now();
  if (!pending || !query.state || query.state !== config.state) throw new TranslatedError(errors.state);
  writeIntegration<PendingAuthorization>(service, {
    config: { state: undefined, stateExpiresAt: undefined, redirectUri: undefined },
  });
  if (query.error || !query.code) throw new TranslatedError(errors.denied);
  return { code: query.code, redirectUri: config.redirectUri! };
};

/**
 * Runs `task` one at a time: asked again meanwhile, it gives the run in progress. Two refreshes in parallel would each
 * invalidate the other's refresh token. `reset` forgets a run in progress, for tests.
 */
export const oneAtATime = <T>(task: () => Promise<T>) => {
  let running: Promise<T> | undefined;
  const run = () => (running ??= task().finally(() => (running = undefined)));
  return Object.assign(run, { reset: () => void (running = undefined) });
};

/** The route that sends the administrator to a service, to sign in and grant access. */
export const authorizeHandler = (authorizeUrl: (_event: Parameters<typeof translatorFor>[0]) => string) =>
  defineHandler(async event => {
    await requireAdmin(event);
    try {
      return redirect(authorizeUrl(event));
    } catch (error) {
      throw httpError(event, 400, error instanceof TranslatedError ? error.key : 'common.error');
    }
  });

// Anything else than one text (a repeated parameter) counts as absent: the state check refuses it.
const text = z.string().optional().catch(undefined);
const querySchema = z.object({ code: text, state: text, error: text });

/** The route a service sends the administrator back to: the outcome is shown on the service's page of the settings. */
export const callbackHandler = (service: string, connect: (_query: CallbackQuery) => Promise<void>) =>
  defineHandler(async event => {
    await requireAdmin(event);
    const page = `/settings/integrations/${service}`;
    try {
      await connect(await getValidatedQuery(event, querySchema));
      return redirect(`${page}?outcome=connected`);
    } catch (failure) {
      const message = errorMessage(failure, translatorFor(event));
      return redirect(`${page}?outcome=error&message=${encodeURIComponent(message)}`);
    }
  });
