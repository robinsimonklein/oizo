import { INTL_LOCALES, type Locale, type Translate } from './locale';

// Dates, numbers, durations and sizes, all through `Intl` in the language of the interface. Every function takes the
// language first, so the server, the browser and the tests format the same way.

const memo = <T>(factory: (_intl: string) => T) => {
  const cache = new Map<Locale, T>();
  return (locale: Locale) => {
    let value = cache.get(locale);
    if (!value) cache.set(locale, (value = factory(INTL_LOCALES[locale])));
    return value;
  };
};

const timeFormat = memo(intl => new Intl.DateTimeFormat(intl, { hour: '2-digit', minute: '2-digit' }));
const preciseTimeFormat = memo(
  intl => new Intl.DateTimeFormat(intl, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
);
const dayFormat = memo(intl => new Intl.DateTimeFormat(intl, { weekday: 'long', day: 'numeric', month: 'long' }));
const shortDayFormat = memo(intl => new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'short' }));
const monthFormat = memo(intl => new Intl.DateTimeFormat(intl, { month: 'long' }));
const dayMonthFormat = memo(intl => new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'long' }));
const dayYearFormat = memo(
  intl => new Intl.DateTimeFormat(intl, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
);
const dayMonthYearFormat = memo(
  intl => new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'long', year: 'numeric' }),
);
const shortMonthFormat = memo(intl => new Intl.DateTimeFormat(intl, { month: 'short' }));
const relativeFormat = memo(intl => new Intl.RelativeTimeFormat(intl, { numeric: 'auto' }));
const collator = memo(intl => new Intl.Collator(intl, { sensitivity: 'base' }));

/** "14:05", or "14:05:09" with `seconds`. */
export const formatTime = (locale: Locale, date: string | Date, seconds = false) =>
  (seconds ? preciseTimeFormat : timeFormat)(locale).format(new Date(date));

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A day for a sentence: "today" and "yesterday" are relative (`relative: true`), any other is a date ("monday 7
 * december"). Lowercase, to be put in the middle of a sentence.
 */
export const describeDay = (locale: Locale, date: string | Date, now = new Date()) => {
  const day = new Date(date);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);

  if (day.toDateString() === now.toDateString()) {
    return { relative: true, text: relativeFormat(locale).format(0, 'day') };
  }
  if (day.toDateString() === yesterday.toDateString()) {
    return { relative: true, text: relativeFormat(locale).format(-1, 'day') };
  }
  return { relative: false, text: dayFormat(locale).format(day) };
};

/** "Today", "Yesterday" or "Monday 7 December". */
export const formatDay = (locale: Locale, date: string | Date, now = new Date()) =>
  capitalize(describeDay(locale, date, now).text);

/**
 * A day said for good, never relative to today: "Monday 7 December", or "7 December" without `weekday`, with the year
 * when it is not this one. For a text read long after it is written, such as a link's preview.
 */
export const formatDate = (
  locale: Locale,
  date: string | Date,
  { weekday = true, now = new Date() }: { weekday?: boolean; now?: Date } = {},
) => {
  const day = new Date(date);
  const sameYear = day.getFullYear() === now.getFullYear();
  const format = weekday ? (sameYear ? dayFormat : dayYearFormat) : sameYear ? dayMonthFormat : dayMonthYearFormat;
  return capitalize(format(locale).format(day));
};

/** "December", "décembre": a month in a sentence. */
export const formatMonth = (locale: Locale, date: string | Date) => monthFormat(locale).format(new Date(date));

/** "8 Dec", "8 déc.". */
export const formatShortDay = (locale: Locale, date: string | Date) => shortDayFormat(locale).format(new Date(date));

/** "8 – 14 December", "8–14 décembre": the days of a period, the month said once when they share it. */
export const formatDayRange = (locale: Locale, from: string | Date, to: string | Date, now = new Date()) => {
  // The year only when the range is not all in the current one.
  const year = [from, to].some(date => new Date(date).getFullYear() !== now.getFullYear());
  return (year ? dayMonthYearFormat : dayMonthFormat)(locale).formatRange(new Date(from), new Date(to));
};

/** Short month names, January first. */
export const monthNames = (locale: Locale) =>
  Array.from({ length: 12 }, (_, month) => capitalize(shortMonthFormat(locale).format(new Date(2024, month, 15))));

const unitFormats = new Map<string, Intl.NumberFormat>();
const unit = (locale: Locale, name: Intl.NumberFormatOptions['unit'], options: Intl.NumberFormatOptions = {}) => {
  const key = `${locale}:${name}:${JSON.stringify(options)}`;
  let format = unitFormats.get(key);
  if (!format) {
    unitFormats.set(
      key,
      (format = new Intl.NumberFormat(INTL_LOCALES[locale], {
        style: 'unit',
        unit: name,
        unitDisplay: 'short',
        ...options,
      })),
    );
  }
  return format;
};

const seconds = (locale: Locale, value: number) => unit(locale, 'second').format(value);
const minutes = (locale: Locale, value: number) => unit(locale, 'minute').format(value);
const hours = (locale: Locale, value: number) => unit(locale, 'hour').format(value);

/** The length of a stay: "25 s", "1 min 10 s". */
export const formatDuration = (locale: Locale, from: string | Date, to: string | Date) => {
  const total = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 1000));
  if (total < 60) return seconds(locale, total);

  const rest = total % 60;
  return `${minutes(locale, Math.floor(total / 60))}${rest ? ` ${seconds(locale, rest)}` : ''}`;
};

/** A cumulated time: "40 s", "12 min", "3 h 05 min". */
export const formatPresence = (locale: Locale, milliseconds: number) => {
  const total = Math.round(milliseconds / 1000);
  if (total < 60) return seconds(locale, total);

  const wholeMinutes = Math.round(total / 60);
  if (wholeMinutes < 60) return minutes(locale, wholeMinutes);

  const rest = wholeMinutes % 60;
  return `${hours(locale, Math.floor(wholeMinutes / 60))}${rest ? ` ${minutes(locale, rest)}` : ''}`;
};

/** A gap between two moments, in minutes: "25 mins", "1 hr 10 mins", "2 hrs" ("25 min", "1 h 10 min"). */
export const formatGap = (locale: Locale, totalMinutes: number) => {
  if (totalMinutes < 60) return minutes(locale, totalMinutes);
  const rest = totalMinutes % 60;
  return `${hours(locale, Math.floor(totalMinutes / 60))}${rest ? ` ${minutes(locale, rest)}` : ''}`;
};

/** A gap where room is scarce: "40 min", "2h 40m" ("2 h 40"). */
export const formatShortGap = (locale: Locale, totalMinutes: number) => {
  if (totalMinutes < 60) return `${totalMinutes}\u00a0min`;
  const hours = Math.floor(totalMinutes / 60);
  const rest = totalMinutes % 60;
  if (locale === 'en') return rest ? `${hours}h\u00a0${rest}m` : `${hours}h`;
  return `${hours}\u00a0h${rest ? `\u00a0${String(rest).padStart(2, '0')}` : ''}`;
};

/** How long a machine has been running, from seconds: "12 min", "5 hr", "3 days". */
export const formatUptime = (locale: Locale, totalSeconds: number) => {
  if (totalSeconds < 3600) return minutes(locale, Math.max(1, Math.round(totalSeconds / 60)));
  if (totalSeconds < 48 * 3600) return hours(locale, Math.round(totalSeconds / 3600));
  return unit(locale, 'day', { unitDisplay: 'long' }).format(Math.round(totalSeconds / 86_400));
};

/** "820 B", "12.4 MB" ("820 o", "12,4 Mo"). */
export const formatBytes = (locale: Locale, bytes: number) => {
  const names = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let value = bytes;
  let index = 0;
  while (value >= 1000 && index < names.length - 1) {
    value /= 1000;
    index++;
  }
  return unit(locale, names[index], { maximumFractionDigits: value < 10 && index ? 1 : 0 }).format(value);
};

/** A number with at most `digits` decimals. */
export const formatNumber = (locale: Locale, value: number, digits = 0) =>
  new Intl.NumberFormat(INTL_LOCALES[locale], { maximumFractionDigits: digits }).format(value);

/** A ratio as a percentage: 0.7 gives "70%" ("70 %"). */
export const formatPercent = (locale: Locale, ratio: number) =>
  new Intl.NumberFormat(INTL_LOCALES[locale], { style: 'percent', maximumFractionDigits: 0 }).format(ratio);

/** A change, signed: 0.31 gives "+31%" ("+31 %"), -1 gives "−100%"; no sign for zero. */
export const formatChange = (locale: Locale, ratio: number) =>
  new Intl.NumberFormat(INTL_LOCALES[locale], {
    style: 'percent',
    maximumFractionDigits: 0,
    signDisplay: 'exceptZero',
  }).format(ratio);

/** "12 °C". */
export const formatTemperature = (locale: Locale, temperature: number) =>
  new Intl.NumberFormat(INTL_LOCALES[locale], {
    style: 'unit',
    unit: 'celsius',
    unitDisplay: 'short',
    maximumFractionDigits: 0,
  }).format(temperature);

/** A wind speed: "35 km/h". */
export const formatWind = (locale: Locale, kilometersPerHour: number) =>
  unit(locale, 'kilometer-per-hour', { maximumFractionDigits: 0 }).format(kilometersPerHour);

/** A length in centimeters, grams or kilometers, for example "13 cm". */
export const formatLength = (locale: Locale, centimeters: number, digits = 0) =>
  unit(locale, 'centimeter', { maximumFractionDigits: digits }).format(centimeters);

export const formatMass = (locale: Locale, grams: number) =>
  grams >= 1000
    ? unit(locale, 'kilogram', { maximumFractionDigits: 1 }).format(grams / 1000)
    : unit(locale, 'gram', { maximumFractionDigits: 0 }).format(grams);

/** A temperature where the unit goes without saying: "3°". */
export const formatDegrees = (locale: Locale, temperature: number) =>
  // `+ 0`: never "-0°".
  `${formatNumber(locale, Math.round(temperature) + 0)}°`;

/** Rainfall in millimeters. */
export const formatRainfall = (locale: Locale, millimeters: number) =>
  unit(locale, 'millimeter', { maximumFractionDigits: 1 }).format(millimeters);

/** The hour of a bar or a grid column: "6 h" in French, "6:00" in English (see `format.hour`). */
export const formatHour = (t: Translate, hour: number) => t('format.hour', { hour });

/** A time of day said in a sentence, in minutes after midnight: "8 h 50" in French, "8:50" in English. */
export const formatClock = (t: Translate, minutes: number) => {
  const hour = Math.floor(minutes / 60);
  return minutes % 60
    ? t('format.clock', { hour, minute: String(minutes % 60).padStart(2, '0') })
    : formatHour(t, hour);
};

/** "a, b and c" ("a, b et c"). */
export const formatList = (locale: Locale, items: string[]) =>
  new Intl.ListFormat(INTL_LOCALES[locale], { style: 'long', type: 'conjunction' }).format(items);

/**
 * Lowercase, to fit in the middle of a sentence. German keeps its capitals: every noun has one, and the texts are
 * written to read well that way.
 */
export const lowercase = (locale: Locale, text: string) => (locale === 'de' ? text : text.toLowerCase());

/** Orders names the way the language does ("Étourneau" next to "Epervier"). */
export const compareNames = (locale: Locale) => collator(locale).compare;

/** Lowercase, without accents: to search for a name whatever the way it is typed. */
export const normalizeSearch = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
