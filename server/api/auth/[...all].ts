import { defineHandler, getRequestIP } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { clientAddress, parseTrustedProxies } from '../../utils/client-ip';

let trusted: ReturnType<typeof parseTrustedProxies> | null = null;

export default defineHandler(event => {
  // better-auth rate-limits sign-in attempts per address, which it reads from `x-forwarded-for`. The header is always
  // replaced: a value sent by the client would let it pick its own bucket and escape the limit. Only proxies listed in
  // `OIZO_TRUSTED_PROXIES` may name the client.
  const connection = getRequestIP(event);
  if (connection) {
    if (trusted === null) trusted = parseTrustedProxies(String(useRuntimeConfig().trustedProxies ?? ''));
    event.req.headers.set(
      'x-forwarded-for',
      clientAddress(connection, event.req.headers.get('x-forwarded-for'), trusted),
    );
  }

  return useAuth().handler(event.req);
});
