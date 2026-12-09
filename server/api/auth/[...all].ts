import { defineHandler, getRequestIP } from 'nitro/h3';

export default defineHandler(event => {
  // better-auth rate-limits sign-in attempts per address, which it only reads from `x-forwarded-for`: with no proxy
  // in front of the app, we put the connection's address there.
  const ip = getRequestIP(event);
  if (ip && !event.req.headers.has('x-forwarded-for')) event.req.headers.set('x-forwarded-for', ip);

  return useAuth().handler(event.req);
});
