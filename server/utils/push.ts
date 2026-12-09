import * as webpush from 'web-push';
import { eq } from 'drizzle-orm';
import { pushSubscriptionTable, settingTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings, isFrigateReadOnly } from './settings';

type Vapid = { publicKey: string; privateKey: string };

const KEY = 'vapidKeys';
let vapid: Vapid | undefined;

/** The instance's VAPID keys: created when first needed, kept in the database (never sent to the browser, except the public one). */
export const getVapid = (): Vapid => {
  if (vapid) return vapid;
  const db = useDrizzle();
  const stored = db.select().from(settingTable).where(eq(settingTable.key, KEY)).get()?.value as Vapid | undefined;
  if (stored?.publicKey && stored.privateKey) return (vapid = stored);

  const keys = webpush.generateVAPIDKeys();
  db.insert(settingTable).values({ key: KEY, value: keys, updatedAt: new Date() }).onConflictDoNothing().run();
  // Another instance may have written in the meantime: the database is authoritative.
  return (vapid = (db.select().from(settingTable).where(eq(settingTable.key, KEY)).get()?.value as Vapid) ?? keys);
};

export type PushMessage = { title: string; body: string; url: string; tag?: string };

/** Sends a message to all of an account's devices. True if at least one received it. A vanished device is forgotten. */
export const sendPush = async (userId: string, message: PushMessage) => {
  // A read-only instance may share its Frigate with the real one: it must not notify anybody.
  if (isFrigateReadOnly()) return false;
  const db = useDrizzle();
  const subscriptions = db.select().from(pushSubscriptionTable).where(eq(pushSubscriptionTable.userId, userId)).all();
  if (!subscriptions.length) return false;

  const { publicKey, privateKey } = getVapid();
  const payload = JSON.stringify(message);
  let delivered = false;

  await Promise.all(
    subscriptions.map(async subscription => {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          // Apple requires a reachable subject; the address is only used by the push service.
          {
            vapidDetails: { subject: getSettings().pushContact, publicKey, privateKey },
            TTL: 12 * 3600,
          },
        );
        delivered = true;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // 404 and 410: the subscription no longer exists (app uninstalled, permission removed).
        if (status === 404 || status === 410) {
          db.delete(pushSubscriptionTable).where(eq(pushSubscriptionTable.id, subscription.id)).run();
        }
      }
    }),
  );
  return delivered;
};
