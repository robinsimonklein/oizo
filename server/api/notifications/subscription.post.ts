import { defineHandler, readValidatedBody } from 'nitro/h3';
import { subscriptionSchema } from '../../../shared/utils/notification';
import { pushSubscriptionTable } from '../../database/schema';

/**
 * Saves this device's subscription, bound to the current session. A device that subscribes again simply changes
 * account, session or keys.
 */
export default defineHandler(async event => {
  const { user, session } = await requireSession(event, { own: true });
  const parsed = await readValidatedBody(event, subscriptionSchema);

  const { endpoint, keys } = parsed;
  // Checked by the API's middleware: it is one of this application's addresses.
  const origin = event.req.headers.get('origin');
  const set = { userId: user.id, sessionId: session.id, p256dh: keys.p256dh, auth: keys.auth, origin };
  useDrizzle()
    .insert(pushSubscriptionTable)
    .values({ ...set, endpoint, createdAt: new Date() })
    .onConflictDoUpdate({ target: pushSubscriptionTable.endpoint, set })
    .run();
  return { ok: true };
});
