import { isDaylight, sunDay } from './sun';
import { type Precipitation, precipitationOf, TEMPERATURE_BANDS, temperatureBand, type Weather } from './weather';

// Statistics computations, done in the browser: days and hours follow its time zone.

export type StatsVisit = {
  siteId: number;
  /** The species named during the visit, with their birds seen at the same time, at most. */
  species: { id: number; birds: number }[];
  startedAt: string;
  endedAt: string | null;
  /** Birds seen at the same time, at most, all species together. */
  birds: number;
};

/** The keys a visit counts in, for the stacked charts: one per species, `other` beyond the colored ones or without. */
const keysOf = ({ species }: StatsVisit, colored: Map<number, string>) =>
  species.length ? [...new Set(species.map(({ id }) => keyOf(id, colored)))] : ['other'];

/** Does a species appear in a visit? */
const has = (visit: StatsVisit, speciesId: number) => visit.species.some(({ id }) => id === speciesId);

export type StatsSpecies = {
  id: number;
  name: string;
  /** The very first visit of the species on the site (or sites), even before the period. ISO date. */
  firstSeenAt: string;
  /** Detection whose image illustrates the species over the period. */
  coverId: string | null;
};

/**
 * One color per species, in ranking order, for the stacked charts. Beyond that, the other species are
 * grouped in gray.
 */
export const SPECIES_COLORS = [1, 2, 3, 4, 5, 6].map(index => `var(--species-${index})`);
export const OTHER_COLOR = 'var(--species-other)';

/** The colored species (the first of the ranking), and the color of each. */
export const speciesColors = (speciesIds: number[]) =>
  new Map(speciesIds.slice(0, SPECIES_COLORS.length).map((id, index) => [id, SPECIES_COLORS[index]!]));

/** Key of a species in the rows of the stacked charts; `other` for the rest. */
const keyOf = (speciesId: number | null, colored: Map<number, string>) =>
  speciesId !== null && colored.has(speciesId) ? `s${speciesId}` : 'other';

const countInto = (row: Record<string, number | string>, key: string) => {
  row[key] = ((row[key] as number | undefined) ?? 0) + 1;
};

/** Visits per day, split between the colored species and the others. */
export const stackedPerDay = (visits: StatsVisit[], from: Date, colored: Map<number, string>, now = new Date()) => {
  const rows = visitsPerDay([], from, now).map(({ date }) => ({
    date,
    row: { day: date.toDateString() } as Record<string, number | string>,
  }));
  const byDay = new Map(rows.map(({ date, row }) => [date.toDateString(), row]));
  for (const visit of visits) {
    const row = byDay.get(new Date(visit.startedAt).toDateString());
    if (row) for (const key of keysOf(visit, colored)) countInto(row, key);
  }
  return rows;
};

/** Visits per arrival hour (24 rows), split between the colored species and the others. */
export const stackedPerHour = (visits: StatsVisit[], colored: Map<number, string>) => {
  const rows = Array.from({ length: 24 }, (_, hour) => ({ hour }) as Record<string, number | string>);
  for (const visit of visits)
    for (const key of keysOf(visit, colored)) countInto(rows[new Date(visit.startedAt).getHours()]!, key);
  return rows;
};

/** One hour of a site's weather. */
export type StatsWeather = Pick<Weather, 'time' | 'temperature' | 'precipitation' | 'snowfall'> & { siteId: number };
export type StatsSite = { id: number; latitude: number; longitude: number };

export type StatsData = {
  species: StatsSpecies[];
  visits: StatsVisit[];
  /** Hour-by-hour weather of the placed sites, over the period. */
  weather: StatsWeather[];
  /** The placed sites, for the sun. */
  sites: StatsSite[];
  /** What GBIF said around the sites about the species, to tell how common they are on a day (`rarityAt`). */
  sectors: StatsSector[];
};

/**
 * Bird observations around a site month by month (January first), and those of each species; a species GBIF never
 * saw there is missing.
 */
export type StatsSector = { siteId: number; totals: number[]; species: Record<number, number[]> };

export type Period = 'week' | 'month' | 'season';

/** Start of the period: midnight 6 or 29 days ago, or the start of the weather season (1 March, June, Sept., Dec.). */
export const periodStart = (period: Period, now = new Date()) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (period === 'week') start.setDate(start.getDate() - 6);
  else if (period === 'month') start.setDate(start.getDate() - 29);
  else {
    // In January and February, the season started in December of the previous year: month -1 leads there.
    const month = start.getMonth() === 11 ? 11 : Math.floor((start.getMonth() + 1) / 3) * 3 - 1;
    start.setMonth(month, 1);
  }
  return start;
};

/** Time of presence in milliseconds; a visit in progress counts for zero. */
export const presence = (visits: Pick<StatsVisit, 'startedAt' | 'endedAt'>[]) =>
  visits.reduce(
    (total, { startedAt, endedAt }) => total + (endedAt ? Date.parse(endedAt) - Date.parse(startedAt) : 0),
    0,
  );

/** One count per day from the start to today, days without visits included. */
export const visitsPerDay = (visits: StatsVisit[], from: Date, now = new Date()) => {
  const counts = new Map<string, number>();
  for (const { startedAt } of visits) {
    const day = new Date(startedAt).toDateString();
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }

  const days: { date: Date; value: number }[] = [];
  for (const date = new Date(from); date <= now; date.setDate(date.getDate() + 1)) {
    days.push({ date: new Date(date), value: counts.get(date.toDateString()) ?? 0 });
  }
  return days;
};

/** 24 counts, one per arrival hour. */
export const visitsPerHour = (visits: StatsVisit[]) => {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const { startedAt } of visits) hours[new Date(startedAt).getHours()]!++;
  return hours;
};

/** 7 days (Monday first) × 24 hours. */
export const weekHourGrid = (visits: { startedAt: string }[]) => {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const { startedAt } of visits) {
    const date = new Date(startedAt);
    grid[(date.getDay() + 6) % 7]![date.getHours()]!++;
  }
  return grid;
};

/** Species by number of visits, then by time of presence. */
export const topSpecies = ({ species, visits }: StatsData) =>
  species
    .map(({ id, name }) => {
      const own = visits.filter(visit => has(visit, id));
      return {
        id,
        name,
        visits: own.length,
        presence: presence(own),
        birds: own.reduce(
          (max, visit) => Math.max(max, ...visit.species.flatMap(item => (item.id === id ? [item.birds] : []))),
          0,
        ),
      };
    })
    .filter(item => item.visits)
    .sort((a, b) => b.visits - a.visits || b.presence - a.presence);

/** Number of different species seen each day, days without visits included. */
export const speciesPerDay = (visits: StatsVisit[], from: Date, now = new Date()) => {
  const species = new Map<string, Set<number>>();
  for (const visit of visits) {
    const day = new Date(visit.startedAt).toDateString();
    for (const { id } of visit.species) species.set(day, (species.get(day) ?? new Set()).add(id));
  }
  return visitsPerDay([], from, now).map(({ date }) => ({ date, value: species.get(date.toDateString())?.size ?? 0 }));
};

/** For each species, its visits hour by hour (24 counts), in the given order. */
export const speciesPerHour = (visits: StatsVisit[], speciesIds: number[]) =>
  speciesIds.map(id => visitsPerHour(visits.filter(visit => has(visit, id))));

/**
 * Arrivals: the first visit of each species over the period, from most recent to oldest.
 * `new` flags a species never seen before.
 */
export const arrivals = ({ species, visits }: StatsData) => {
  const first = new Map<number, string>();
  for (const { species, startedAt } of visits) {
    for (const { id } of species) if (!first.has(id) || startedAt < first.get(id)!) first.set(id, startedAt);
  }
  return species
    .flatMap(({ id, name, firstSeenAt }) => {
      const at = first.get(id);
      return at ? [{ id, name, at, new: Date.parse(firstSeenAt) >= Date.parse(at) }] : [];
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
};

/**
 * The most birds present at once on a site: each visit's headcount, all species together. Visits of a site only
 * overlap once merged or split by hand: their headcounts then add up.
 */
export const maxTogether = (visits: StatsVisit[]) => {
  const bySite = new Map<number, StatsVisit[]>();
  for (const visit of visits) bySite.set(visit.siteId, [...(bySite.get(visit.siteId) ?? []), visit]);
  let max = 0;
  for (const list of bySite.values()) {
    // At the same instant, a visit that ends leaves before the next one arrives.
    const changes = list
      .flatMap(({ startedAt, endedAt, birds }) => [
        { at: Date.parse(startedAt), delta: birds },
        { at: endedAt ? Date.parse(endedAt) : Infinity, delta: -birds },
      ])
      .sort((a, b) => a.at - b.at || a.delta - b.delta);
    let present = 0;
    for (const { delta } of changes) max = Math.max(max, (present += delta));
  }
  return max;
};

/** The largest number of birds seen together: over the period (all species together), and per species. */
export const maxBirds = (visits: StatsVisit[]) => {
  const bySpecies = new Map<number, number>();
  for (const { species } of visits) {
    for (const { id, birds } of species) bySpecies.set(id, Math.max(bySpecies.get(id) ?? 0, birds));
  }
  return { overall: maxTogether(visits), bySpecies };
};

const HOUR = 60 * 60 * 1000;

/** Visits per daylight hour for a kind of weather: `key` is a precipitation kind or a temperature band (its index). */
export type Affluence<Key> = { key: Key; hours: number; visits: number; perHour: number };

/**
 * Visits per daylight hour depending on the weather: dry, rain or snow, and by temperature band. Only
 * elapsed daytime hours (at mid-hour) count, so the effect of night is not mixed with that of the weather.
 */
export const weatherAffluence = (data: Pick<StatsData, 'visits' | 'weather' | 'sites'>, now = new Date()) => {
  const sites = new Map(data.sites.map(site => [site.id, site]));
  // Visits per site and per hour.
  const counts = new Map<string, number>();
  // Before a site's first visit, the camera may not have been running: those hours do not count.
  const firstHour = new Map<number, number>();
  for (const visit of data.visits) {
    const hour = Math.floor(Date.parse(visit.startedAt) / HOUR) * HOUR;
    firstHour.set(visit.siteId, Math.min(firstHour.get(visit.siteId) ?? Infinity, hour));
    const key = `${visit.siteId}:${hour}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const precipitation = new Map<Precipitation, { hours: number; visits: number }>();
  const bands = TEMPERATURE_BANDS.map(() => ({ hours: 0, visits: 0 }));
  for (const hour of data.weather) {
    const time = Date.parse(hour.time);
    const site = sites.get(hour.siteId);
    if (!site || time < (firstHour.get(hour.siteId) ?? Infinity) || time + HOUR > now.getTime()) continue;
    if (!isDaylight(new Date(time + HOUR / 2), site.latitude, site.longitude)) continue;

    const visits = counts.get(`${hour.siteId}:${time}`) ?? 0;
    const kind = precipitationOf(hour);
    const total = precipitation.get(kind) ?? { hours: 0, visits: 0 };
    precipitation.set(kind, { hours: total.hours + 1, visits: total.visits + visits });
    if (hour.temperature !== null) {
      const band = bands[temperatureBand(hour.temperature)]!;
      band.hours++;
      band.visits += visits;
    }
  }

  const rate = <Key>(key: Key, { hours, visits }: { hours: number; visits: number }): Affluence<Key> => ({
    key,
    hours,
    visits,
    perHour: hours ? visits / hours : 0,
  });
  return {
    precipitation: (['dry', 'rain', 'snow'] as Precipitation[])
      .filter(kind => precipitation.has(kind))
      .map(kind => rate(kind, precipitation.get(kind)!)),
    temperature: bands.flatMap((band, index) => (band.hours ? [rate(index, band)] : [])),
  };
};

/**
 * The first bird of each day relative to sunrise, in minutes (negative: before sunrise). Returns the
 * median, or null without a placed site.
 */
export const firstBirdAfterSunrise = (data: Pick<StatsData, 'visits' | 'sites'>) => {
  const sites = new Map(data.sites.map(site => [site.id, site]));
  const firsts = new Map<string, Date>();
  for (const visit of data.visits) {
    if (!sites.has(visit.siteId)) continue;
    const at = new Date(visit.startedAt);
    const key = `${visit.siteId}:${at.toDateString()}`;
    if (!firsts.has(key) || at < firsts.get(key)!) firsts.set(key, at);
  }

  const gaps = [...firsts].flatMap(([key, at]) => {
    const site = sites.get(Number(key.split(':')[0]))!;
    const day = sunDay(at, site.latitude, site.longitude);
    return day ? [Math.round((at.getTime() - day.sunrise.getTime()) / 60_000)] : [];
  });
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)]!;
};
