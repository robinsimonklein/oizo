import { and, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { ADMIN_ROLE } from '../../shared/utils/account';
import { DEFAULT_LOCALE, isLocale } from '../../shared/utils/locale';
import {
  DEFAULT_QUIET_END,
  DEFAULT_QUIET_START,
  DEFAULT_TYPES,
  isQuiet,
  MAX_INDIVIDUAL,
  type NotificationPreference,
  type NotificationType,
} from '../../shared/utils/notification';
import { notificationPreferenceTable, notificationTable, pushSubscriptionTable, userTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { reviewDraft, visitDrafts, type NotificationDraft } from './notification-rules';
import { sendPush } from './push';
import { isFrigateReadOnly } from './settings';
import { checkHealth } from './notification-health';

const DAY = 24 * 3600 * 1000;
/** Titles listed in the grouped message; the others are counted. */
const DIGEST_NAMED = 3;

/** An account's settings, or the defaults as long as it has chosen nothing. */
export const preferenceOf = (userId: string): NotificationPreference => {
  const row = useDrizzle()
    .select()
    .from(notificationPreferenceTable)
    .where(eq(notificationPreferenceTable.userId, userId))
    .get();
  return row
    ? {
        types: row.types as NotificationType[],
        quietStart: row.quietStart,
        quietEnd: row.quietEnd,
        timezone: row.timezone,
      }
    : {
        types: DEFAULT_TYPES,
        quietStart: DEFAULT_QUIET_START,
        quietEnd: DEFAULT_QUIET_END,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
};

/** Puts notifications in the queue of the accounts concerned: subscribed to Web Push, having chosen this type. */
export const enqueue = (drafts: NotificationDraft[], now: Date) => {
  if (!drafts.length) return 0;
  const db = useDrizzle();
  const subscribed = new Set(
    db
      .select({ id: pushSubscriptionTable.userId })
      .from(pushSubscriptionTable)
      .all()
      .map(row => row.id),
  );
  const users = db
    .select({ id: userTable.id, role: userTable.role, locale: userTable.locale, banned: userTable.banned })
    .from(userTable)
    .all()
    // A banned account receives nothing.
    .filter(user => subscribed.has(user.id) && !user.banned);

  let created = 0;
  for (const user of users) {
    const { types, timezone } = preferenceOf(user.id);
    for (const draft of drafts) {
      if (!types.includes(draft.type)) continue;
      if (draft.type === 'health' && user.role !== ADMIN_ROLE) continue;
      // The unique key avoids sending again an event already announced to this account.
      const { title, body } = draft.render(isLocale(user.locale) ? user.locale : DEFAULT_LOCALE, timezone);
      const result = db
        .insert(notificationTable)
        .values({
          userId: user.id,
          type: draft.type,
          key: draft.key,
          url: draft.url,
          image: draft.image ?? null,
          title,
          body,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run();
      created += Number(result.changes);
    }
  }
  return created;
};

/** Sends what is waiting, account by account: during quiet hours only health goes through, beyond three messages only one goes out. */
export const dispatchPending = async (now: Date) => {
  // Read-only Frigate: nothing is sent.
  if (isFrigateReadOnly()) return 0;
  const db = useDrizzle();
  const pending = db
    .select()
    .from(notificationTable)
    .where(and(isNull(notificationTable.sentAt), gte(notificationTable.createdAt, new Date(now.getTime() - DAY))))
    .orderBy(notificationTable.createdAt)
    .all();

  const byUser = Map.groupBy(pending, row => row.userId);
  let sent = 0;

  // Accounts are served side by side: a slow device of one account does not hold back the others.
  const dispatchUser = async (userId: string, rows: typeof pending) => {
    const quiet = isQuiet(now, preferenceOf(userId));
    const due = quiet ? rows.filter(row => row.type === 'health') : rows;
    if (!due.length) return;

    const locale = db
      .select({ locale: userTable.locale })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .get()?.locale;
    const language = isLocale(locale) ? locale : DEFAULT_LOCALE;
    const t = translator(language);

    let ids: number[] = [];
    if (due.length > MAX_INDIVIDUAL) {
      // The titles are mostly species names: the body lists the first ones and counts the rest.
      const titles = due.slice(0, DIGEST_NAMED).map(row => row.title);
      if (due.length > DIGEST_NAMED) {
        titles.push(t('notifications.messages.digestMore', { count: due.length - DIGEST_NAMED }));
      }
      const body = new Intl.ListFormat(language, { type: 'conjunction' }).format(titles);
      if (
        await sendPush(userId, {
          title: t('notifications.messages.digest', { count: due.length }),
          body,
          url: '/',
          tag: 'digest',
        })
      ) {
        ids = due.map(row => row.id);
      }
    } else {
      const results = await Promise.all(
        due.map(async row => ({
          id: row.id,
          ok: await sendPush(userId, {
            title: row.title,
            body: row.body,
            url: row.url,
            tag: row.key,
            ...(row.image ? { image: row.image } : {}),
          }),
        })),
      );
      ids = results.filter(result => result.ok).map(result => result.id);
    }

    if (ids.length) {
      db.update(notificationTable).set({ sentAt: now }).where(inArray(notificationTable.id, ids)).run();
      sent += ids.length;
    }
  };

  await Promise.allSettled([...byUser].map(([userId, rows]) => dispatchUser(userId, rows)));
  return sent;
};

/** One run: detects events, queues them, sends, then forgets the very old ones. */
export const runNotifications = async (now = new Date()) => {
  // Read-only Frigate: no notification is prepared either, so none is sent in bulk once the mode is turned off.
  if (isFrigateReadOnly()) return 0;
  const drafts = [
    ...visitDrafts(now),
    ...[await reviewDraft(now)].filter(draft => draft !== null),
    ...(await checkHealth(now)),
  ];
  enqueue(drafts, now);
  const sent = await dispatchPending(now);
  useDrizzle()
    .delete(notificationTable)
    .where(lt(notificationTable.createdAt, new Date(now.getTime() - 30 * DAY)))
    .run();
  return sent;
};
