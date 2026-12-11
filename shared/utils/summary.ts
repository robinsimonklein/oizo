import { formatHour, formatList, formatNumber, formatRainfall, formatTemperature } from './format';
import type { Locale, Translate } from './locale';
import { sunDay } from './sun';
import { precipitationOf } from './weather';
import type { StatsData } from './stats';

// A site's day summary, computed without an LLM in the browser (days and hours follow its time zone).

export type DayWindow = { from: Date; to: Date; sun: boolean };

type Position = { latitude: number | null; longitude: number | null };

const HOUR = 60 * 60 * 1000;

/** From sunrise to sunset when the site has a position, otherwise from midnight to midnight. */
export const dayWindow = (day: Date, position?: Position | null): DayWindow => {
  if (position?.latitude != null && position.longitude != null) {
    const sun = sunDay(day, position.latitude, position.longitude);
    if (sun) return { from: sun.sunrise, to: sun.sunset, sun: true };
  }
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from, to, sun: false };
};

const previousDay = (day: Date) => {
  const previous = new Date(day);
  previous.setDate(previous.getDate() - 1);
  return previous;
};

/**
 * The day to summarize: today, or the day before while the sun has not risen. `previous` is the window of the
 * day before, for comparison.
 */
export const summaryDays = (now: Date, position?: Position | null) => {
  let day = new Date(now);
  let window = dayWindow(day, position);
  if (now < window.from) {
    day = previousDay(day);
    window = dayWindow(day, position);
  }
  return { day, window, previous: dayWindow(previousDay(day), position) };
};

export type SummaryHighlight =
  | { kind: 'new'; species: { id: number; name: string }[] }
  | { kind: 'group'; speciesId: number; name: string; birds: number }
  | { kind: 'top'; speciesId: number; name: string; visits: number };

export type DaySummary = {
  visits: number;
  species: number;
  /** Visits of the day before over the same duration; null if there were none (camera possibly stopped). */
  previousVisits: number | null;
  /** The most active hour: from `hour` h to `hour + 1` h. */
  peak: { hour: number; visits: number } | null;
  highlight: SummaryHighlight | null;
  weather: { min: number; max: number; precipitation: 'dry' | 'rain' | 'snow'; rainfall: number } | null;
};

/**
 * The facts of a day (`tellDay` turns them into a text). `data` only contains the visits of one site. A day in
 * progress only counts elapsed time, and is compared with the day before over the same duration.
 */
export const summarizeDay = (
  data: Pick<StatsData, 'species' | 'visits' | 'weather'>,
  { window, previous }: { window: DayWindow; previous: DayWindow },
  now = new Date(),
): DaySummary => {
  const end = Math.min(now.getTime(), window.to.getTime());
  const elapsed = Math.max(0, end - window.from.getTime());
  const inWindow = (at: string, from: Date, until: number) =>
    Date.parse(at) >= from.getTime() && Date.parse(at) < until;

  const visits = data.visits.filter(visit => inWindow(visit.startedAt, window.from, end));
  const previousCount = data.visits.filter(visit =>
    inWindow(visit.startedAt, previous.from, previous.from.getTime() + elapsed),
  ).length;

  const names = new Map(data.species.map(({ id, name }) => [id, name]));
  const counts = new Map<number, number>();
  for (const { species } of visits) {
    for (const { id } of species) counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  // The peak: the clock hour with the most visits (the earliest in case of a tie).
  const hours = new Map<number, number>();
  for (const { startedAt } of visits) {
    const hour = new Date(startedAt).getHours();
    hours.set(hour, (hours.get(hour) ?? 0) + 1);
  }
  const [peakHour, peakVisits] = [...hours].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [];
  const peak = peakHour === undefined || visits.length < 3 ? null : { hour: peakHour, visits: peakVisits! };

  // What stands out: a species seen for the first time, otherwise a group, otherwise the most frequent.
  const rank = [...counts].sort((a, b) => b[1] - a[1]);
  const newcomers = rank.flatMap(([id]) => {
    const first = data.species.find(item => item.id === id)?.firstSeenAt;
    return first && inWindow(first, window.from, end) ? [{ id, name: names.get(id)! }] : [];
  });
  // The largest group of one species.
  const biggest = visits
    .flatMap(visit => visit.species)
    .reduce<{ id: number; birds: number } | null>(
      (best, item) => (item.birds > (best?.birds ?? 1) ? item : best),
      null,
    );
  const [topId, topVisits] = rank[0] ?? [];
  const highlight: SummaryHighlight | null = newcomers.length
    ? { kind: 'new', species: newcomers }
    : biggest
      ? { kind: 'group', speciesId: biggest.id, name: names.get(biggest.id)!, birds: biggest.birds }
      : topId === undefined
        ? null
        : { kind: 'top', speciesId: topId, name: names.get(topId)!, visits: topVisits! };

  const hoursOfWeather = data.weather.filter(hour => inWindow(hour.time, new Date(window.from.getTime() - HOUR), end));
  const temperatures = hoursOfWeather.flatMap(hour => (hour.temperature === null ? [] : [hour.temperature]));
  const kinds = hoursOfWeather.map(precipitationOf);
  const weather = temperatures.length
    ? {
        min: Math.round(Math.min(...temperatures)),
        max: Math.round(Math.max(...temperatures)),
        precipitation: kinds.includes('snow')
          ? ('snow' as const)
          : kinds.includes('rain')
            ? ('rain' as const)
            : ('dry' as const),
        rainfall: hoursOfWeather.reduce((sum, hour) => sum + (hour.precipitation ?? 0), 0),
      }
    : null;

  return {
    visits: visits.length,
    species: counts.size,
    previousVisits: previousCount || null,
    peak,
    highlight,
    weather,
  };
};

/** A day's summary as a few sentences, in the language of `t`. */
export const tellDay = (
  { visits, species, previousVisits, peak, highlight, weather }: DaySummary,
  locale: Locale,
  t: Translate,
) => {
  if (!visits) return t('summary.none');

  const compared =
    previousVisits === null
      ? ''
      : visits === previousVisits
        ? t('summary.sameAsBefore')
        : t(visits > previousVisits ? 'summary.moreThanBefore' : 'summary.fewerThanBefore', {
            count: Math.abs(visits - previousVisits),
          });
  const sentences = [
    t('summary.opening', {
      visits: t('summary.visits', { count: visits }),
      species: species ? t('summary.ofSpecies', { species: t('summary.speciesCount', { count: species }) }) : '',
      compared,
    }),
  ];
  if (peak) {
    sentences.push(
      t('summary.peak', {
        from: formatHour(t, peak.hour),
        to: formatHour(t, peak.hour + 1),
        visits: t('summary.visits', { count: peak.visits }),
      }),
    );
  }

  if (highlight?.kind === 'new') {
    const names = highlight.species.map(({ name }) => name);
    sentences.push(t('summary.firstTime', { count: names.length, names: formatList(locale, names) }));
  } else if (highlight?.kind === 'group') {
    sentences.push(t('summary.group', { birds: highlight.birds, name: highlight.name }));
  } else if (highlight) {
    sentences.push(
      t('summary.top', { name: highlight.name, visits: t('summary.visits', { count: highlight.visits }) }),
    );
  }

  if (weather) {
    const rain =
      weather.precipitation === 'rain' && weather.rainfall >= 0.1
        ? ` (${formatRainfall(locale, weather.rainfall)})`
        : '';
    const range =
      weather.min === weather.max
        ? formatTemperature(locale, weather.min)
        : t('summary.range', { min: formatNumber(locale, weather.min), max: formatTemperature(locale, weather.max) });
    sentences.push(t('summary.weather', { sky: t(`summary.sky.${weather.precipitation}`), rain, range }));
  }
  return sentences.join(' ');
};
