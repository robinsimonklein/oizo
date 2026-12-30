import { z } from 'zod';
import { canEdit, roleOf } from './account';

/** What can trigger a notification. */
export const NOTIFICATION_TYPES = [
  'evening_summary',
  'visit',
  'new_species',
  'season_first',
  'back',
  'rare',
  'to_review',
  'seeds',
  'inaturalist',
  'health',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

// The label and description of each type are `notifications.types.<type>.label` and `.description`.

/** Types received as long as the account has chosen nothing: all but every single visit, for the curious only. */
export const DEFAULT_TYPES: NotificationType[] = NOTIFICATION_TYPES.filter(type => type !== 'visit');
/** Whether an account of this role can receive a type: only what it can act on, or see. */
export const receivesType = (type: NotificationType, role: string | null | undefined) => {
  if (type === 'health' || type === 'inaturalist') return roleOf(role) === 'admin';
  return type === 'to_review' ? canEdit(role) : true;
};

/** Default quiet hours: 10 pm to 7 am. */
export const DEFAULT_QUIET_START = 22 * 60;
export const DEFAULT_QUIET_END = 7 * 60;

/** Beyond this, pending notifications go out as a single message. */
export const MAX_INDIVIDUAL = 3;
/** Visits are announced at most once in this many minutes: those that come closer together are grouped. */
export const VISIT_GROUP_MINUTES = 10;
/** The evening summary comes this many minutes after sunset. */
export const SUMMARY_AFTER_SUNSET = 60;
/** Without a sunset (no site placed, polar day or night), it comes at 8 pm, in minutes since midnight. */
export const SUMMARY_WITHOUT_SUNSET = 20 * 60;
/** Visits to review from which a reminder is sent. */
export const REVIEW_REMINDER_THRESHOLD = 5;
/** A species observed fewer times than this around the site is called rare. */
export const RARE_OCCURRENCES = 50;
/** A species seen less than this many days ago is not "back". */
export const RETURN_AFTER_DAYS = 30;
/** A species absent for at least this many days is announced as back, whatever the season. */
export const BACK_AFTER_DAYS = 14;

export const preferenceSchema = z.object({
  types: z.array(z.enum(NOTIFICATION_TYPES)).max(NOTIFICATION_TYPES.length),
  quietStart: z.number().int().min(0).max(1439),
  quietEnd: z.number().int().min(0).max(1439),
  timezone: z.string().min(1).max(100),
});
export type NotificationPreference = z.infer<typeof preferenceSchema>;

// Web Push services of the browsers (Chrome and derivatives, Firefox, Edge, Safari): the server only ever sends to them.
const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
];
const PUSH_HOST_SUFFIXES = ['.notify.windows.com', '.push.apple.com'];

/** True for the address of a known Web Push service, over https on its default port, without credentials. */
export const isPushEndpoint = (endpoint: string) => {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some(suffix => host.endsWith(suffix));
};

/** True for the address of Apple's push service (Safari, and the applications installed from it). */
export const isApplePush = (endpoint: string) => new URL(endpoint).hostname.toLowerCase().endsWith('.push.apple.com');

export const subscriptionSchema = z.object({
  endpoint: z.string().max(2048).refine(isPushEndpoint, 'Unknown push service'),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
});

/** Minutes elapsed since midnight at `date`, in the given time zone (the server's if unknown). */
export const minutesOfDay = (date: Date, timezone?: string) => {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
      timeZone: timezone,
    }).formatToParts(date);
  } catch {
    return date.getHours() * 60 + date.getMinutes();
  }
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
};

/** True during quiet hours, which may cross midnight. */
export const isQuiet = (date: Date, { quietStart, quietEnd, timezone }: Omit<NotificationPreference, 'types'>) => {
  if (quietStart === quietEnd) return false;
  const now = minutesOfDay(date, timezone);
  return quietStart < quietEnd ? now >= quietStart && now < quietEnd : now >= quietStart || now < quietEnd;
};

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** Meteorological season of the site's hemisphere (null without a position): spring from March to May in the north, from September to November in the south. */
export const seasonOf = (date: Date, latitude: number | null): Season | null => {
  // Without a position the hemisphere is unknown: no season is guessed.
  if (latitude === null) return null;
  const month = date.getUTCMonth();
  const north: Season =
    month >= 2 && month <= 4
      ? 'spring'
      : month <= 7 && month >= 5
        ? 'summer'
        : month <= 10 && month >= 8
          ? 'autumn'
          : 'winter';
  if (latitude >= 0) return north;
  const opposite: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
  return opposite[north];
};

/** Start (UTC) of the season containing `date`. */
export const seasonStart = (date: Date): Date => {
  const month = date.getUTCMonth();
  // Start month of the meteorological season (north; the south has the same dates, only the name changes).
  const startMonth = month === 11 ? 11 : month < 2 ? -1 : Math.floor((month - 2) / 3) * 3 + 2;
  return new Date(Date.UTC(date.getUTCFullYear(), startMonth, 1));
};

// The sentence part naming each season is `notifications.seasons.<season>`.
