import { defineHandler } from 'nitro/h3';

export default defineHandler(event => {
  // better-auth rate-limits sign-in attempts per address, which it reads from `x-forwarded-for`. The header is always
  // replaced: a value sent by the client would let it pick its own bucket and escape the limit. Only proxies listed in
  // `OIZO_TRUSTED_PROXIES` may name the client.
  const address = requestAddress(event);
  if (address) event.req.headers.set('x-forwarded-for', address);

  return useAuth().handler(event.req);
});
