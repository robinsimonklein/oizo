import { getRequestIP, type H3Event } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { clientAddress, parseTrustedProxies } from './client-ip';
import { httpError } from './i18n';

let trusted: ReturnType<typeof parseTrustedProxies> | null = null;

/** The client's address, told apart from what the client itself says (`clientAddress`). */
export const requestAddress = (event: H3Event) => {
  const connection = getRequestIP(event);
  if (!connection) return;
  if (trusted === null) trusted = parseTrustedProxies(String(useRuntimeConfig().trustedProxies ?? ''));
  return clientAddress(connection, event.req.headers.get('x-forwarded-for'), trusted);
};

/** Counts the attempts of each key over a window. A single Node server: memory is enough. Exported for tests. */
export const createAttemptLimit = (max: number, windowMs: number) => {
  const windows = new Map<string, { count: number; endsAt: number }>();

  /** False once `key` has made too many. */
  return (key: string, now = Date.now()) => {
    for (const [other, { endsAt }] of windows) if (endsAt <= now) windows.delete(other);
    const current = windows.get(key) ?? { count: 0, endsAt: now + windowMs };
    current.count++;
    windows.set(key, current);
    return current.count <= max;
  };
};

const allowed = createAttemptLimit(20, 60_000);

/** For the routes that anyone can call with a link's token: 20 calls a minute from an address, all together. */
export const limitAttempts = (event: H3Event) => {
  if (!allowed(requestAddress(event) ?? '')) throw httpError(event, 429, 'auth.errors.tooManyAttempts');
};
