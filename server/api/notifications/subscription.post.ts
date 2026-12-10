import { defineHandler, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { subscriptionSchema } from '../../../shared/utils/notification';
import { pushSubscriptionTable } from '../../database/schema';

/**
 * Saves this device's subscription, bound to the current session. A device that subscribes again simply changes
 * account, session or keys.
 */
export default defineHandler(async event => {
  const { user, session } = await requireSession(event);
  const parsed = subscriptionSchema.safeParse(await readBody(event));
  if (!parsed.success) throw new HTTPError({ status: 400, message: z.prettifyError(parsed.error) });

  const { endpoint, keys } = parsed.data;
  const set = { userId: user.id, sessionId: session.id, p256dh: keys.p256dh, auth: keys.auth };
  useDrizzle()
    .insert(pushSubscriptionTable)
    .values({ ...set, endpoint, createdAt: new Date() })
    .onConflictDoUpdate({ target: pushSubscriptionTable.endpoint, set })
    .run();
  return { ok: true };
});
