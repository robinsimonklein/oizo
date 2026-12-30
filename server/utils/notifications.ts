import { and, eq, gt, gte, inArray, isNull, lt, notInArray } from 'drizzle-orm';
import { DEFAULT_LOCALE, isLocale } from '../../shared/utils/locale';
import {
  DEFAULT_QUIET_END,
  DEFAULT_QUIET_START,
  DEFAULT_TYPES,
  isQuiet,
  MAX_INDIVIDUAL,
  type NotificationPreference,
  type NotificationType,
  receivesType,
  VISIT_GROUP_MINUTES,
} from '../../shared/utils/notification';
import { notificationPreferenceTable, notificationTable, pushSubscriptionTable, userTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { eveningSummaryDraft } from './evening-summary';
import {
  everyVisitDrafts,
  groupedSpeciesText,
  groupedVisitsText,
  isMistaken,
  reviewDraft,
  visitDrafts,
  type NotificationDraft,
} from './notification-rules';
import { sendPush, type PushMessage } from './push';
import { isFrigateReadOnly } from './settings';
import { checkHealth, isUrgent } from './notification-health';
import { reserveDrafts } from './reserve';
import { DAY } from '../../shared/utils/time';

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

/**
 * Puts notifications in the queue of the accounts concerned: subscribed to Web Push, having chosen this type.
 * `personal` adds the ones that depend on the account's own settings.
 */
export const enqueue = (
  drafts: NotificationDraft[],
  now: Date,
  personal: (_preference: NotificationPreference) => NotificationDraft[] = () => [],
) => {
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
    const preference = preferenceOf(user.id);
    const { types, timezone } = preference;
    for (const draft of [...drafts, ...personal(preference)]) {
      if (!types.includes(draft.type)) continue;
      if (!receivesType(draft.type, user.role)) continue;
      // A visit already announced for what makes it special is not announced again as a mere visit.
      if (draft.type === 'visit' && isAnnounced(user.id, draft.url)) continue;
      // Nor is a species of a visit announced for a second reason (an older visit came in meanwhile).
      if (isSpeciesAnnounced(user.id, draft)) continue;
      if (draft.type === 'new_species') forgetMistake(user.id, draft, now);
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

/**
 * True when the account was told about this page by something else than a visit's own notification. What iNaturalist
 * says of a visit does not announce it.
 */
const isAnnounced = (userId: string, url: string) =>
  !!useDrizzle()
    .select({ id: notificationTable.id })
    .from(notificationTable)
    .where(
      and(
        eq(notificationTable.userId, userId),
        eq(notificationTable.url, url),
        notInArray(notificationTable.type, ['visit', 'inaturalist']),
      ),
    )
    .limit(1)
    .get();

/** The site and species a species' notification is about, from its key (`type:site:species…`). */
const SPECIES_KEY = /^(?:new_species|season_first|back|rare):(\d+:\d+)(?::|$)/;

/** True when the account was told about this species of this visit already, whatever the reason given. */
const isSpeciesAnnounced = (userId: string, { key, url }: NotificationDraft) => {
  const subject = SPECIES_KEY.exec(key)?.[1];
  if (!subject) return false;
  return useDrizzle()
    .select({ key: notificationTable.key })
    .from(notificationTable)
    .where(and(eq(notificationTable.userId, userId), eq(notificationTable.url, url)))
    .all()
    .some(row => SPECIES_KEY.exec(row.key)?.[1] === subject);
};

/** Frees the key of a species announced as new by mistake, so that its real first visit is announced. */
const forgetMistake = (userId: string, { key, startedAt }: NotificationDraft, now: Date) => {
  const db = useDrizzle();
  const announced = db
    .select()
    .from(notificationTable)
    .where(and(eq(notificationTable.userId, userId), eq(notificationTable.key, key)))
    .get();
  if (!announced || !startedAt || !isMistaken(announced, startedAt, now)) return;
  const row = eq(notificationTable.id, announced.id);
  // Sent, it stays in the log under another key; still waiting, it has nothing true to say.
  if (announced.sentAt)
    db.update(notificationTable)
      .set({ key: `${key}:mistaken:${announced.id}` })
      .where(row)
      .run();
  else db.delete(notificationTable).where(row).run();
};

/** True when the account was told about visits a moment ago: the next ones wait, to be grouped. */
const isVisitHeld = (userId: string, now: Date) =>
  !!useDrizzle()
    .select({ id: notificationTable.id })
    .from(notificationTable)
    .where(
      and(
        eq(notificationTable.userId, userId),
        eq(notificationTable.type, 'visit'),
        gt(notificationTable.sentAt, new Date(now.getTime() - VISIT_GROUP_MINUTES * 60 * 1000)),
      ),
    )
    .limit(1)
    .get();

/**
 * Sends what is waiting, account by account: during quiet hours only outages go through, visits close together make
 * one message, and beyond three messages only one goes out.
 */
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
    const preference = preferenceOf(userId);
    const quiet = isQuiet(now, preference);
    const due = quiet ? rows.filter(isUrgent) : rows;
    if (!due.length) return;

    const locale = db
      .select({ locale: userTable.locale })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .get()?.locale;
    const language = isLocale(locale) ? locale : DEFAULT_LOCALE;
    const t = translator(language);

    // A message to send, and the notifications it stands for.
    type Parcel = { ids: number[]; message: PushMessage };
    const parcelOf = (row: (typeof due)[number]): Parcel => ({
      ids: [row.id],
      message: {
        title: row.title,
        body: row.body,
        url: row.url,
        tag: row.key,
        ...(row.image ? { image: row.image } : {}),
      },
    });

    const ids: number[] = [];
    const parcels: Parcel[] = [];
    // The new species first: those of one visit make one message.
    for (const [url, rows] of Map.groupBy(
      due.filter(row => row.type === 'new_species'),
      row => row.url,
    )) {
      const keys = rows.map(row => row.key);
      const text = rows.length > 1 && groupedSpeciesText(url, keys, language, preference.timezone);
      if (text) parcels.push({ ids: rows.map(row => row.id), message: { ...parcelOf(rows[0]!).message, ...text } });
      else parcels.push(...rows.map(parcelOf));
    }
    parcels.push(...due.filter(row => row.type !== 'visit' && row.type !== 'new_species').map(parcelOf));
    // A visit that turned out to be special while it waited is announced as such only.
    const [superseded, visits] = [true, false].map(announced =>
      due.filter(row => row.type === 'visit' && isAnnounced(userId, row.url) === announced),
    ) as [typeof due, typeof due];
    if (superseded.length) {
      const old = superseded.map(row => row.id);
      db.delete(notificationTable).where(inArray(notificationTable.id, old)).run();
    }
    if (visits.length && !isVisitHeld(userId, now)) {
      const last = visits.at(-1)!;
      const text = groupedVisitsText(
        visits.map(row => row.key),
        language,
        preference.timezone,
      );
      if (!text) {
        // Every visit is gone since: nothing left to say.
        ids.push(...visits.map(row => row.id));
      } else if (visits.length === 1) {
        parcels.push(parcelOf(last));
      } else {
        const { message } = parcelOf(last);
        parcels.push({ ids: visits.map(row => row.id), message: { ...message, ...text, url: '/visits' } });
      }
    }

    if (parcels.length > MAX_INDIVIDUAL) {
      // The titles are mostly species names: the body lists the first ones and counts the rest.
      const titles = parcels.slice(0, DIGEST_NAMED).map(({ message }) => message.title);
      titles.push(t('notifications.messages.digestMore', { count: parcels.length - DIGEST_NAMED }));
      const body = new Intl.ListFormat(language, { type: 'conjunction' }).format(titles);
      const title = t('notifications.messages.digest', { count: parcels.length });
      if (await sendPush(userId, { title, body, url: '/', tag: 'digest' })) {
        ids.push(...parcels.flatMap(parcel => parcel.ids));
      }
    } else {
      const results = await Promise.all(
        parcels.map(async parcel => ((await sendPush(userId, parcel.message)) ? parcel.ids : [])),
      );
      ids.push(...results.flat());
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
    ...reserveDrafts(),
    // Last: a visit announced above is not announced twice.
    ...everyVisitDrafts(now),
  ];
  enqueue(drafts, now, preference => {
    if (!preference.types.includes('evening_summary')) return [];
    const summary = eveningSummaryDraft(now, preference);
    return summary ? [summary] : [];
  });
  const sent = await dispatchPending(now);
  useDrizzle()
    .delete(notificationTable)
    .where(lt(notificationTable.createdAt, new Date(now.getTime() - 30 * DAY)))
    .run();
  return sent;
};
