/**
 * The host passkeys are bound to. A passkey belongs to one host name, which the server has to name itself: the host
 * of a request cannot be trusted for it. So it is that of `OIZO_AUTH_URL`, and `localhost` without it. The browser
 * only offers passkeys there, and over https (or on localhost): see `usePasskeys()`.
 */
export const passkeyHost = (authUrl: string) => {
  try {
    return new URL(authUrl).hostname;
  } catch {
    return 'localhost';
  }
};

/**
 * In dev, the origins accepted besides `OIZO_AUTH_URL`'s: the same localhost address over the other scheme, so that
 * `pnpm dev --https` signs in (and runs passkey ceremonies) with an `http://localhost` public address, and the other
 * way round. Nothing for any other host, nor without a public address (each request's origin is then accepted).
 */
export const devTrustedOrigins = (authUrl: string): string[] => {
  let url: URL;
  try {
    url = new URL(authUrl);
  } catch {
    return [];
  }
  if (url.hostname !== 'localhost' || !['http:', 'https:'].includes(url.protocol)) return [];
  const other = new URL(url.origin);
  other.protocol = url.protocol === 'http:' ? 'https:' : 'http:';
  return [other.origin];
};
