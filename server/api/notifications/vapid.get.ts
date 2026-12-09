import { defineHandler } from 'nitro/h3';

/** The public key the browser uses to subscribe. */
export default defineHandler(async event => {
  await requireSession(event);
  return { publicKey: getVapid().publicKey };
});
