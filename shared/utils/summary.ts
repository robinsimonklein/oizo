import type { Translate } from './locale';
import { lessRare, rarityAt } from './rarity';
import type { VisitRarity } from './species';
import { sunDay } from './sun';
import { precipitationOf } from './weather';
import { mainSpecies, type StatsData, type StatsVisit } from './stats';
import { HOUR } from './time';

// A site's day summary, computed without an LLM in the browser (days and hours follow its time zone).

export type DayWindow = {
  from: Date;
  to: Date;
  sun: boolean;
  /** With a position: when the sun rises and sets, within the window. */
  sunrise?: Date;
  sunset?: Date;
};

type Position = { latitude: number | null; longitude: number | null };

/**
 * From dawn to dusk (civil twilight: it is light enough for birds a while before sunrise and after sunset) when the
 * site has a position, otherwise from midnight to midnight.
 */
export const dayWindow = (day: Date, position?: Position | null): DayWindow => {
  if (position?.latitude != null && position.longitude != null) {
    const sun = sunDay(day, position.latitude, position.longitude);
    if (sun) return { from: sun.dawn, to: sun.dusk, sun: true, sunrise: sun.sunrise, sunset: sun.sunset };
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
 * The day to summarize: today, or the day before until dawn. `previous` is the window of the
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

/** The visits of a day so far: those that started in its window, before `now`. */
const visitsOf = (visits: StatsVisit[], window: DayWindow, now: Date) => {
  const end = Math.min(now.getTime(), window.to.getTime());
  return visits.filter(({ startedAt }) => {
    const at = Date.parse(startedAt);
    return at >= window.from.getTime() && at < end;
  });
};

export type DayHour = {
  /** Start of the clock hour. */
  at: Date;
  visits: number;
  /** The hour's visits by main species, the most frequent of the day first; `null` for visits without species. */
  species: { id: number | null; visits: number }[];
};

/**
 * A day hour by hour, for its chart: every clock hour its window touches, each with the visits that started in it,
 * split by the main species of each visit.
 */
export const dayHours = (visits: StatsVisit[], window: DayWindow, now = new Date()): DayHour[] => {
  const today = visitsOf(visits, window, now);
  const totals = new Map<number | null, number>();
  for (const visit of today) totals.set(mainSpecies(visit), (totals.get(mainSpecies(visit)) ?? 0) + 1);
  const order = [...totals].sort((a, b) => b[1] - a[1]).map(([id]) => id);

  const first = new Date(window.from);
  first.setMinutes(0, 0, 0);
  const hours: DayHour[] = [];
  for (let at = first; at < window.to; at = new Date(at.getTime() + HOUR)) {
    const inHour = today.filter(visit => {
      const start = Date.parse(visit.startedAt);
      return start >= at.getTime() && start < at.getTime() + HOUR;
    });
    hours.push({
      at,
      visits: inHour.length,
      species: order.flatMap(id => {
        const count = inHour.filter(visit => mainSpecies(visit) === id).length;
        return count ? [{ id, visits: count }] : [];
      }),
    });
  }
  return hours;
};

export type DaySpecies = {
  id: number;
  name: string;
  coverId: string | null;
  /** Visits of the day the species was seen in. */
  visits: number;
  /** Seen for the very first time that day. */
  isNew: boolean;
  /** How common it is that day in the sector of the sites it came to, the least rare one kept. */
  rarity: VisitRarity | null;
};

/** The species of a day, the most seen first. */
export const daySpecies = (
  data: Pick<StatsData, 'species' | 'visits'> & Partial<Pick<StatsData, 'sectors'>>,
  window: DayWindow,
  now = new Date(),
): DaySpecies[] => {
  const counts = new Map<number, number>();
  const sites = new Map<number, Set<number>>();
  for (const { species, siteId } of visitsOf(data.visits, window, now)) {
    for (const id of new Set(species.map(item => item.id))) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      sites.set(id, (sites.get(id) ?? new Set()).add(siteId));
    }
  }
  // Judged at the middle of the day, around each site it came to.
  const at = new Date((window.from.getTime() + window.to.getTime()) / 2);
  const rarityOf = (id: number) =>
    (data.sectors ?? [])
      .filter(sector => sites.get(id)?.has(sector.siteId))
      .flatMap(sector => rarityAt(sector.species[id] ?? null, sector.totals, at) ?? [])
      .sort(lessRare)[0] ?? null;
  return data.species
    .flatMap(({ id, name, coverId, firstSeenAt }) => {
      const visits = counts.get(id);
      const first = Date.parse(firstSeenAt);
      return visits
        ? [
            {
              id,
              name,
              coverId,
              visits,
              isNew: first >= window.from.getTime() && first < window.to.getTime(),
              rarity: rarityOf(id),
            },
          ]
        : [];
    })
    .sort((a, b) => b.visits - a.visits);
};

/**
 * What stands out among visits: species seen for the very first time since `from`, otherwise the largest group of one
 * species, otherwise the most frequent one.
 */
export const highlightOf = (
  species: StatsData['species'],
  visits: StatsVisit[],
  from: Date,
): SummaryHighlight | null => {
  const names = new Map(species.map(({ id, name }) => [id, name]));
  const counts = new Map<number, number>();
  for (const visit of visits) {
    for (const { id } of visit.species) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const rank = [...counts].sort((a, b) => b[1] - a[1]);
  const newcomers = rank.flatMap(([id]) => {
    const first = species.find(item => item.id === id)?.firstSeenAt;
    return first && Date.parse(first) >= from.getTime() ? [{ id, name: names.get(id)! }] : [];
  });
  if (newcomers.length) return { kind: 'new', species: newcomers };
  // The largest group of one species.
  const biggest = visits
    .flatMap(visit => visit.species)
    .reduce<{ id: number; birds: number } | null>(
      (best, item) => (item.birds > (best?.birds ?? 1) ? item : best),
      null,
    );
  if (biggest) return { kind: 'group', speciesId: biggest.id, name: names.get(biggest.id)!, birds: biggest.birds };
  const [topId, topVisits] = rank[0] ?? [];
  return topId === undefined ? null : { kind: 'top', speciesId: topId, name: names.get(topId)!, visits: topVisits! };
};

/**
 * The facts of a day (`dayHeadline` makes a title of what stands out). `data` only contains the visits of one site. A day in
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
    highlight: highlightOf(data.species, visits, window.from),
    weather,
  };
};

/** What stands out in a day, as a title, in the language of `t`. */
export const dayHeadline = ({ visits, highlight }: Pick<DaySummary, 'visits' | 'highlight'>, t: Translate) => {
  if (!visits) return t('summary.none');
  if (highlight?.kind === 'new') {
    return highlight.species.length === 1
      ? t('summary.headline.new', { name: highlight.species[0]!.name })
      : t('summary.headline.newSeveral', { count: highlight.species.length });
  }
  if (highlight?.kind === 'group') return t('summary.headline.group', { name: highlight.name, birds: highlight.birds });
  if (highlight) return t('summary.headline.top', { name: highlight.name });
  return t('summary.visits', { count: visits });
};
