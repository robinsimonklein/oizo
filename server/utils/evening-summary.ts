import { and, desc, eq, gte, inArray, lte, min } from 'drizzle-orm';
import {
  minutesOfDay,
  type NotificationPreference,
  SUMMARY_AFTER_SUNSET,
  SUMMARY_WITHOUT_SUNSET,
  isQuiet,
} from '../../shared/utils/notification';
import type { StatsVisit } from '../../shared/utils/stats';
import { dayHeadline, highlightOf } from '../../shared/utils/summary';
import { sunDay } from '../../shared/utils/sun';
import { siteTable, speciesTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { clock, photoOf, type NotificationDraft } from './notification-rules';
import { speciesName } from './species';
import { HOUR, MINUTE } from '../../shared/utils/time';

/** Past this delay (server stopped, notifications enabled late at night), the day is no longer summed up. */
const CATCH_UP = 3 * HOUR;
/** The summary may come this long before sunset at the earliest, to go out ahead of the quiet hours. */
const EARLIEST_BEFORE_SUNSET = HOUR;
/** Visits from which the busiest hour means something. */
const PEAK_VISITS = 3;

const pad = (value: number) => String(value).padStart(2, '0');
const dateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

type Preference = Pick<NotificationPreference, 'quietStart' | 'quietEnd' | 'timezone'>;

/**
 * When an account gets a day's summary: an hour after sunset, or just before its quiet hours when they start by then
 * (summer evenings), as long as the sun is about to set. Otherwise the summary waits for the end of the quiet hours.
 */
export const summaryTime = (sunset: Date, preference: Preference) => {
  const due = new Date(sunset.getTime() + SUMMARY_AFTER_SUNSET * MINUTE);
  if (!isQuiet(due, preference)) return due;
  const sinceQuiet = (minutesOfDay(due, preference.timezone) - preference.quietStart + 24 * 60) % (24 * 60);
  // Two minutes ahead: the task runs every minute, and one run at least must fall before the quiet hours.
  const before = new Date(due.getTime() - (sinceQuiet + 2) * MINUTE);
  return before.getTime() >= sunset.getTime() - EARLIEST_BEFORE_SUNSET ? before : due;
};

/** The day to sum up now for an account, if its time has come: its identifier, and when it started. */
export const summaryDay = (now: Date, preference: Preference): { key: string; from: Date } | null => {
  const positions = useDrizzle()
    .select({ latitude: siteTable.latitude, longitude: siteTable.longitude })
    .from(siteTable)
    .all()
    .flatMap(({ latitude, longitude }) => (latitude !== null && longitude !== null ? [{ latitude, longitude }] : []));

  let sunSets = false;
  // Yesterday too: far from the server's time zone, the evening of a day may fall on the server's next one.
  for (const offset of [0, -1]) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const suns = positions.flatMap(({ latitude, longitude }) => sunDay(day, latitude, longitude) ?? []);
    if (!suns.length) continue;
    sunSets = true;
    // Several sites: from the first dawn to the last sunset.
    const sunset = new Date(Math.max(...suns.map(sun => sun.sunset.getTime())));
    const due = summaryTime(sunset, preference).getTime();
    if (now.getTime() >= due && now.getTime() < due + CATCH_UP) {
      return { key: dateKey(day), from: new Date(Math.min(...suns.map(sun => sun.dawn.getTime()))) };
    }
  }
  if (sunSets) return null;

  // No site placed, or a sun that does not set: a fixed time, in the account's time zone.
  const minutes = minutesOfDay(now, preference.timezone);
  if (minutes < SUMMARY_WITHOUT_SUNSET || minutes >= SUMMARY_WITHOUT_SUNSET + CATCH_UP / MINUTE) return null;
  const from = new Date(now.getTime() - minutes * MINUTE);
  from.setSeconds(0, 0);
  // Midday of the account's day names it, whatever the server's time zone.
  return { key: new Date(from.getTime() + 12 * HOUR).toISOString().slice(0, 10), from };
};

/** The day's summary for an account, once its time has come. Nothing on a day without visits. */
export const eveningSummaryDraft = (now: Date, preference: Preference): NotificationDraft | null => {
  const day = summaryDay(now, preference);
  if (!day) return null;
  const db = useDrizzle();

  const visits = db
    .select({ id: visitTable.id, siteId: visitTable.siteId, startedAt: visitTable.startedAt })
    .from(visitTable)
    .where(and(gte(visitTable.startedAt, day.from), lte(visitTable.startedAt, now)))
    .orderBy(desc(visitTable.startedAt))
    .all();
  if (!visits.length) return null;

  const seen = db
    .select({ visitId: visitSpeciesTable.visitId, birds: visitSpeciesTable.birds, species: speciesTable })
    .from(visitSpeciesTable)
    .innerJoin(speciesTable, eq(visitSpeciesTable.speciesId, speciesTable.id))
    .where(
      inArray(
        visitSpeciesTable.visitId,
        visits.map(visit => visit.id),
      ),
    )
    .all();
  const byVisit = Map.groupBy(seen, row => row.visitId);
  const species = new Map(seen.map(row => [row.species.id, row.species]));
  const firstSeen = new Map(
    db
      .select({ id: visitSpeciesTable.speciesId, at: min(visitTable.startedAt) })
      .from(visitSpeciesTable)
      .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
      .where(inArray(visitSpeciesTable.speciesId, [...species.keys()]))
      .groupBy(visitSpeciesTable.speciesId)
      .all()
      .map(({ id, at }) => [id, at!]),
  );
  const stats: StatsVisit[] = visits.map(visit => ({
    siteId: visit.siteId,
    species: (byVisit.get(visit.id) ?? []).map(row => ({ id: row.species.id, birds: row.birds })),
    startedAt: visit.startedAt.toISOString(),
    endedAt: null,
    birds: 1,
  }));

  // What stands out does not depend on the language, only its wording does.
  const highlightIn = (locale: Parameters<typeof speciesName>[1]) =>
    highlightOf(
      [...species.values()].map(item => ({
        id: item.id,
        name: speciesName(item, locale),
        firstSeenAt: firstSeen.get(item.id)!.toISOString(),
        coverId: null,
      })),
      stats,
      day.from,
    );
  const highlight = highlightIn('en');
  const pictured = highlight && (highlight.kind === 'new' ? highlight.species[0]!.id : highlight.speciesId);
  const image = pictured
    ? visits
        .filter(visit => byVisit.get(visit.id)?.some(row => row.species.id === pictured))
        .map(visit => photoOf(visit.id, pictured))
        .find(Boolean)
    : undefined;

  return {
    type: 'evening_summary',
    key: `evening_summary:${day.key}`,
    url: '/',
    ...(image ? { image } : {}),
    render: (locale, timeZone) => {
      const t = translator(locale);
      const counts = {
        visits: t('summary.visits', { count: visits.length }),
        species: t('summary.species', { count: species.size }),
      };
      // The busiest clock hour, in the recipient's time zone; the earliest in case of a tie.
      const hours = [...Map.groupBy(visits, visit => Math.floor(minutesOfDay(visit.startedAt, timeZone) / 60))];
      const [, busiest] = hours.sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0]!;
      const first = busiest[0]!.startedAt;
      const start = new Date(first.getTime() - (minutesOfDay(first, timeZone) % 60) * MINUTE);
      const peak =
        visits.length >= PEAK_VISITS && busiest.length > 1
          ? ` ${t('notifications.messages.eveningSummary.peak', {
              from: clock(start, locale, timeZone),
              to: clock(new Date(start.getTime() + HOUR), locale, timeZone),
            })}`
          : '';
      return {
        title: dayHeadline({ visits: visits.length, highlight: highlightIn(locale) }, t),
        body: t('notifications.messages.eveningSummary.body', counts) + peak,
      };
    },
  };
};
