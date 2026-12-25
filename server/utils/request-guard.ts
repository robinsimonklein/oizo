/** Largest JSON body accepted by the API. The model upload (`PUT /api/model`) streams its file and has no limit. */
export const MAX_BODY_SIZE = 64 * 1024;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** True for a request that changes something, by its method. */
export const isWrite = (method: string) => !SAFE_METHODS.has(method.toUpperCase());

/** Routes exempt from the body limit: only the administrator's model upload. */
export const isBodyLimitExempt = (method: string, path: string) => method === 'PUT' && path === '/api/model';

const hostOf = (url: string) => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return undefined;
  }
};

/**
 * True when a state-changing request comes from another origin. The session cookie is `SameSite=Lax`, which still lets
 * a page on a sibling origin of the same site (another port, another subdomain) send it: the `Origin` header has to
 * name this application. A request without `Origin` (not from a browser) is judged by `Sec-Fetch-Site` when present.
 * better-auth checks its own routes. Exported for tests.
 */
export const isCrossOrigin = (method: string, headers: Headers, authUrl: string) => {
  if (!isWrite(method)) return false;
  const origin = headers.get('origin');
  if (!origin) {
    const site = headers.get('sec-fetch-site');
    return site === 'cross-site' || site === 'same-site';
  }
  return isForeignOrigin(origin, headers, authUrl);
};

/** True when `origin` is not this application's: its host is neither the request's nor `OIZO_AUTH_URL`'s. */
export const isForeignOrigin = (origin: string, headers: Headers, authUrl: string) => {
  const host = hostOf(origin);
  if (!host) return true;
  const allowed = [headers.get('host'), headers.get('x-forwarded-host')?.split(',')[0], authUrl && hostOf(authUrl)]
    .filter((value): value is string => !!value)
    .map(value => value.trim().toLowerCase());
  return !allowed.includes(host);
};
