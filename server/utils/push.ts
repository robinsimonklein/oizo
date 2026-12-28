import * as webpush from 'web-push';
import { eq } from 'drizzle-orm';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { isApplePush, isPushEndpoint } from '../../shared/utils/notification';
import { pushSubscriptionTable, settingTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { decryptSecret, encryptSecret, isEncrypted } from './secrets';
import { getSettings, isFrigateReadOnly } from './settings';
import { reportFailure } from './jobs';

type Vapid = { publicKey: string; privateKey: string };

const KEY = 'vapidKeys';
/** A device that does not answer within this delay counts as a failed delivery. */
export const PUSH_TIMEOUT_MS = 10_000;
let vapid: Vapid | undefined;

/** The stored key pair, if its private key is sealed and opens with the current root secret. */
const readVapid = (): Vapid | undefined => {
  const stored = useDrizzle().select().from(settingTable).where(eq(settingTable.key, KEY)).get()?.value as
    Partial<Vapid> | undefined;
  if (!stored?.publicKey || !isEncrypted(stored.privateKey)) return undefined;
  const opened = decryptSecret(stored.privateKey);
  return opened && !opened.stale ? { publicKey: stored.publicKey, privateKey: opened.text } : undefined;
};

/**
 * The instance's VAPID keys: created when first needed, kept in the database with the private key sealed like the
 * other stored secrets (only the public one is sent to the browser). A pair stored in plain by an earlier version, or
 * sealed with another root secret, is replaced: the devices subscribed with it are forgotten and subscribe again.
 */
export const getVapid = (): Vapid => {
  if (vapid) return vapid;
  const current = readVapid();
  if (current) return (vapid = current);

  const db = useDrizzle();
  const keys = webpush.generateVAPIDKeys();
  const value = { publicKey: keys.publicKey, privateKey: encryptSecret(keys.privateKey) };
  db.transaction(tx => {
    tx.delete(pushSubscriptionTable).run();
    tx.insert(settingTable)
      .values({ key: KEY, value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: settingTable.key, set: { value, updatedAt: new Date() } })
      .run();
  });
  return (vapid = keys);
};

/** Forgets the cached key pair (tests). */
export const resetVapidCache = () => {
  vapid = undefined;
};

/** What the service worker shows. `image`, relative to the application, is ignored where unsupported (iOS). */
export type PushMessage = { title: string; body: string; url: string; tag?: string; image?: string };

/**
 * The message as Apple devices get it, a declarative one (iOS 18.4 and later): the system shows it and opens its
 * address itself. An iPhone does not tell the service worker about a tap when Oizo was opened from its icon (WebKit
 * bug 268797): the application then only came back on the page it was on. The plain members stay for the service worker
 * of older systems. WebKit only takes a whole URL, so without the application's address the message stays plain.
 */
const declarative = (message: PushMessage, origin: string | null) => {
  const base = origin || String(useRuntimeConfig().authUrl ?? '');
  if (!URL.canParse(message.url, base)) return message;
  const { title, body, tag } = message;
  const navigate = new URL(message.url, base).href;
  return { ...message, web_push: 8030, notification: { title, body, navigate, ...(tag ? { tag } : {}) } };
};

/** Sends a message to all of an account's devices. True if at least one received it. A vanished device is forgotten. */
export const sendPush = async (userId: string, message: PushMessage) => {
  // A read-only instance may share its Frigate with the real one: it must not notify anybody.
  if (isFrigateReadOnly()) return false;
  const db = useDrizzle();
  const subscriptions = db.select().from(pushSubscriptionTable).where(eq(pushSubscriptionTable.userId, userId)).all();
  if (!subscriptions.length) return false;

  const { publicKey, privateKey } = getVapid();
  let delivered = false;

  await Promise.all(
    subscriptions.map(async subscription => {
      // Only browser push services are contacted, whatever an older version accepted.
      if (!isPushEndpoint(subscription.endpoint)) {
        db.delete(pushSubscriptionTable).where(eq(pushSubscriptionTable.id, subscription.id)).run();
        return;
      }
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          // Elsewhere, the service worker shows it: it adds the photo.
          JSON.stringify(isApplePush(subscription.endpoint) ? declarative(message, subscription.origin) : message),
          // Apple requires a reachable subject; the address is only used by the push service.
          {
            vapidDetails: { subject: getSettings().pushContact, publicKey, privateKey },
            TTL: 12 * 3600,
            timeout: PUSH_TIMEOUT_MS,
          },
        );
        delivered = true;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // 404 and 410: the subscription no longer exists (app uninstalled, permission removed).
        if (status === 404 || status === 410) {
          db.delete(pushSubscriptionTable).where(eq(pushSubscriptionTable.id, subscription.id)).run();
        } else {
          reportFailure(error, new URL(subscription.endpoint).host);
        }
      }
    }),
  );
  return delivered;
};
