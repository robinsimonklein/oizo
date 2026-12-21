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
