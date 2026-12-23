import { ANOMALY_BAND_KEYS, type AnomalyBand, anomalyBand, calendarDay, type ClimateNormal } from './climate';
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

/** Does a species appear in a visit? */
const has = (visit: StatsVisit, speciesId: number) => visit.species.some(({ id }) => id === speciesId);

export type StatsSpecies = {
  id: number;
  name: string;
  /** The very first visit of the species on the site (or sites), even before the period. ISO date. */
  firstSeenAt: string;
  /** Detection whose image illustrates the species over the period. */
  coverId: string | null;
  /** The color it holds on every screen (a slot from 1, see `SPECIES_COLORS`), when it is a usual one. */
  color?: number | null;
};

/**
 * One color per species, for the stacked charts and a visit's timeline. Beyond that, the other species are grouped in
 * gray. A usual species of the installation holds one of them for good (its `color`, a slot from 1), so that it is the
 * same on every screen; the colors nobody present holds go to the other species, in ranking order.
 */
export const SPECIES_COLORS = [1, 2, 3, 4, 5, 6].map(index => `var(--species-${index})`);
export const OTHER_COLOR = 'var(--species-other)';

/** The slot each species holds, among those given. */
export const colorSlots = (species: { id: number | null; color?: number | null }[]) =>
  new Map(species.flatMap(({ id, color }) => (id !== null && color ? [[id, color] as const] : [])));

/**
 * The colored species and the color of each, in the order of the ranking. A species keeps the color of its slot
 * wherever it ranks; the others take the colors left, the first of the ranking first.
 */
export const speciesColors = (speciesIds: number[], slots: Map<number, number> = new Map()) => {
  const free = new Set(SPECIES_COLORS.keys());
  const taken = new Map<number, number>();
  for (const id of speciesIds) {
    const index = (slots.get(id) ?? 0) - 1;
    if (!free.delete(index)) continue;
    taken.set(id, index);
  }
  for (const id of speciesIds) {
    if (taken.has(id)) continue;
    const [index] = free;
    if (index === undefined) break;
    free.delete(index);
    taken.set(id, index);
  }
  return new Map(speciesIds.flatMap(id => (taken.has(id) ? [[id, SPECIES_COLORS[taken.get(id)!]!] as const] : [])));
};

/** A species takes a free color once it has come this many times: a bird named once by mistake does not. */
export const COLOR_MIN_VISITS = 3;
/** With every color held, a species takes the place of the least seen holder once it has come this many times more. */
export const COLOR_TAKEOVER = 2;

/**
 * Who holds which color, from who held one and how many visits each species has: a holder keeps its color as long as
 * it has visits, whatever its rank, so that colors do not move as the ranking does. The free ones go to the most seen
 * species without one; with none left, only a species seen far more often than the least seen holder takes its place.
 */
export const assignColorSlots = (visits: Map<number, number>, held: Map<number, number>) => {
  const slots = new Map([...held].filter(([id]) => (visits.get(id) ?? 0) > 0));
  const waiting = [...visits]
    .filter(([id, count]) => !slots.has(id) && count >= COLOR_MIN_VISITS)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [id, count] of waiting) {
    const used = new Set(slots.values());
    const free = SPECIES_COLORS.map((_, index) => index + 1).find(slot => !used.has(slot));
    if (free !== undefined) {
      slots.set(id, free);
      continue;
    }
    const [weakest, slot] = [...slots].reduce((least, holder) =>
      visits.get(holder[0])! < visits.get(least[0])! ? holder : least,
    );
    if (count < COLOR_TAKEOVER * visits.get(weakest)!) break;
    slots.delete(weakest);
    slots.set(id, slot);
  }
  return slots;
};

/** The species a visit is drawn as in the charts: the one with the most birds; null without any. */
export const mainSpecies = ({ species }: Pick<StatsVisit, 'species'>) =>
  species.reduce<{ id: number; birds: number } | null>(
    (main, item) => (item.birds > (main?.birds ?? 0) ? item : main),
    null,
  )?.id ?? null;

/** Some visits for a stacked bar: by main species, the colored ones in their order, then all the others (`null`). */
export type StackedVisits = { visits: number; parts: { id: number | null; visits: number }[] };

const stackOf = (visits: StatsVisit[], colored: Map<number, string>): StackedVisits => {
  const counts = new Map<number | null, number>();
  for (const visit of visits) {
    const id = mainSpecies(visit);
    const key = id !== null && colored.has(id) ? id : null;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return {
    visits: visits.length,
    parts: [...colored.keys(), null].flatMap(id => (counts.has(id) ? [{ id, visits: counts.get(id)! }] : [])),
  };
};

const groupBy = <Key>(visits: StatsVisit[], keyOf: (_visit: StatsVisit) => Key) => {
  const groups = new Map<Key, StatsVisit[]>();
  for (const visit of visits) {
    const key = keyOf(visit);
    const group = groups.get(key);
    if (group) group.push(visit);
    else groups.set(key, [visit]);
  }
  return groups;
};

/**
 * Every day from `from` to today, days without visits included: its visits stacked by main species, and the number of
 * different species seen.
 */
export const periodDays = (visits: StatsVisit[], from: Date, colored: Map<number, string>, now = new Date()) => {
  const byDay = groupBy(visits, visit => new Date(visit.startedAt).toDateString());
  return visitsPerDay([], from, now).map(({ date }) => {
    const own = byDay.get(date.toDateString()) ?? [];
    return {
      date,
      ...stackOf(own, colored),
      species: new Set(own.flatMap(visit => visit.species.map(({ id }) => id))).size,
    };
  });
};

/** The 24 clock hours (index = hour): the visits that arrived in each, stacked by main species. */
export const periodHours = (visits: StatsVisit[], colored: Map<number, string>) => {
  const byHour = groupBy(visits, visit => new Date(visit.startedAt).getHours());
  return Array.from({ length: 24 }, (_, hour) => stackOf(byHour.get(hour) ?? [], colored));
};

/** A time of day in hours after midnight, local time: 8.5 for 08:30. */
const hoursOf = (at: Date) => at.getHours() + at.getMinutes() / 60;

/**
 * Sunrise and sunset at a position over a period, in hours after midnight (local time), averaged over its days; null
 * where the sun neither rises nor sets.
 */
export const periodSun = (from: Date, to: Date, latitude: number, longitude: number) => {
  const days: { sunrise: number; sunset: number }[] = [];
  for (const date = new Date(from); date <= to; date.setDate(date.getDate() + 1)) {
    const sun = sunDay(date, latitude, longitude);
    if (sun) days.push({ sunrise: hoursOf(sun.sunrise), sunset: hoursOf(sun.sunset) });
  }
  if (!days.length) return null;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return { sunrise: mean(days.map(day => day.sunrise)), sunset: mean(days.map(day => day.sunset)) };
};

/**
 * The clock hours worth drawing, `from` included and `to` excluded: an hour before the first arrival (or sunrise) to an
 * hour after the last one (or sunset), widened around them to `least` hours. The whole day without any visit.
 */
export const hourRange = (counts: number[], sun: { sunrise: number; sunset: number } | null, least = 0) => {
  const busy = counts.flatMap((count, hour) => (count ? [hour] : []));
  if (!busy.length) return { from: 0, to: 24 };
  const first = Math.min(busy[0]!, ...(sun ? [Math.floor(sun.sunrise)] : []));
  const last = Math.max(busy.at(-1)!, ...(sun ? [Math.floor(sun.sunset)] : []));
  const from = Math.max(0, first - 1);
  const to = Math.min(24, last + 2);
  const length = Math.min(24, Math.max(least, to - from));
  // Widened on both sides, then kept within the day.
  const start = Math.min(Math.max(0, from - Math.floor((length - (to - from)) / 2)), 24 - length);
  return { from: start, to: start + length };
};

/** One hour of a site's weather. */
export type StatsWeather = Pick<Weather, 'time' | 'temperature' | 'precipitation' | 'snowfall'> & {
  siteId: number;
  /** Open-Meteo's temperature where a station replaces it, to compare with the normal (`temperature` otherwise). */
  areaTemperature?: number | null;
};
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
  /** The seasonal normals of the placed sites, by calendar day. */
  normals: ClimateNormal[];
};

/**
 * Bird observations around a site month by month (January first), and those of each species; a species GBIF never
 * saw there is missing.
 */
export type StatsSector = { siteId: number; totals: number[]; species: Record<number, number[]> };

export type Period = 'week' | 'month' | 'season' | 'year';

/**
 * Start of the period: midnight 6 or 29 days ago, the start of the weather season (1 March, June, Sept., Dec.), or
 * 1 January.
 */
export const periodStart = (period: Period, now = new Date()) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (period === 'week') start.setDate(start.getDate() - 6);
  else if (period === 'month') start.setDate(start.getDate() - 29);
  else if (period === 'year') start.setMonth(0, 1);
  else {
    // In January and February, the season started in December of the previous year: month -1 leads there.
    const month = start.getMonth() === 11 ? 11 : Math.floor((start.getMonth() + 1) / 3) * 3 - 1;
    start.setMonth(month, 1);
  }
  return start;
};

/** What a period is compared with: the one just before it, or the same one a year earlier. */
export type ComparisonBasis = 'previous' | 'lastYear';

/**
 * The window a period is compared with, as long as the period so far: the same number of days and hours from the start
 * of the previous period (7 or 30 days before, the season or the year before), or of the same period a year earlier.
 * For a year, both are the same.
 */
export const comparisonWindow = (period: Period, basis: ComparisonBasis, now = new Date()) => {
  const start = periodStart(period, now);
  const from = new Date(start);
  if (basis === 'lastYear' || period === 'year') from.setFullYear(from.getFullYear() - 1);
  else if (period === 'week') from.setDate(from.getDate() - 7);
  else if (period === 'month') from.setDate(from.getDate() - 30);
  else from.setMonth(from.getMonth() - 3, 1);
  // Shifted by calendar days, so that a change of daylight saving time in between moves nothing.
  const to = new Date(from);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - start.getTime()) / 86_400_000);
  to.setDate(to.getDate() + days);
  to.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
  return { from, to };
};

/** Relative change from `before` to `after`; null when there was nothing before. */
export const relativeChange = (after: number, before: number) => (before ? (after - before) / before : null);

/** Least visits, in one period or the other, for a species' change to be worth telling. */
export const FEW_VISITS = 5;

/** Least relative change for a species to count as more or less present. */
export const NOTABLE_CHANGE = 0.25;

type RankedSpecies = { id: number; name: string; visits: number };

/**
 * From one period to the other: the species that came and had not then, those that had come and did not, and among
 * the others those that came notably more or less often (by visits; with enough visits behind them).
 */
export const compareSpecies = (current: RankedSpecies[], previous: RankedSpecies[]) => {
  const before = new Map(previous.map(item => [item.id, item]));
  const now = new Set(current.map(item => item.id));
  const changes = current.flatMap(item => {
    const earlier = before.get(item.id);
    if (!earlier || Math.max(item.visits, earlier.visits) < FEW_VISITS) return [];
    const change = relativeChange(item.visits, earlier.visits)!;
    return Math.abs(change) >= NOTABLE_CHANGE ? [{ ...item, change }] : [];
  });
  return {
    arrived: current.filter(item => !before.has(item.id)),
    gone: previous.filter(item => !now.has(item.id)),
    more: changes.filter(item => item.change > 0).sort((a, b) => b.change - a.change),
    fewer: changes.filter(item => item.change < 0).sort((a, b) => a.change - b.change),
  };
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

/**
 * Visits by month and clock hour, January first, only the months with some: birds keep no week, but their day follows
 * the light, later in winter, earlier in spring. The years add up.
 */
export const monthHourGrid = (visits: { startedAt: string }[]) => {
  const grid = Array.from({ length: 12 }, () => Array.from({ length: 24 }, () => 0));
  for (const { startedAt } of visits) {
    const date = new Date(startedAt);
    grid[date.getMonth()]![date.getHours()]!++;
  }
  return grid.flatMap((values, month) => (values.some(Boolean) ? [{ month, values }] : []));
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

/** For each species, its visits hour by hour (24 counts), in the given order. */
export const speciesPerHour = (visits: StatsVisit[], speciesIds: number[]) =>
  speciesIds.map(id => visitsPerHour(visits.filter(visit => has(visit, id))));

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

/** Below this many hours, a kind of weather is too thin a sample to compare with the others. */
export const FEW_HOURS = 5;

/** Visits per daylight hour for a kind of weather: `key` is a precipitation kind or a temperature band (its index). */
export type Affluence<Key> = { key: Key; hours: number; visits: number; perHour: number };

/**
 * Visits per daylight hour depending on the weather: dry, rain or snow, and by temperature band. Only
 * elapsed daytime hours (at mid-hour) count, so the effect of night is not mixed with that of the weather.
 */
export const weatherAffluence = (
  data: Pick<StatsData, 'visits' | 'weather' | 'sites'> & Partial<Pick<StatsData, 'normals'>>,
  now = new Date(),
) => {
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
  const { days: gaps } = normalGaps(data, now);
  const anomalies = new Map<AnomalyBand, { hours: number; visits: number }>();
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
    const gap = gaps.get(dayKey(hour.siteId, new Date(time)));
    if (gap !== undefined) {
      const total = anomalies.get(anomalyBand(gap)) ?? { hours: 0, visits: 0 };
      anomalies.set(anomalyBand(gap), { hours: total.hours + 1, visits: total.visits + visits });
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
    anomaly: ANOMALY_BAND_KEYS.filter(band => anomalies.has(band)).map(band => rate(band, anomalies.get(band)!)),
  };
};

const dayKey = (siteId: number, time: Date) => `${siteId}:${time.toDateString()}`;
/** A day counts once most of its hours are known and it is over. */
const MIN_DAY_HOURS = 20;

/**
 * How far each elapsed day of the period was from the seasonal normal on each site (its mean temperature, Open-Meteo's,
 * minus the normal of its date), and the mean of those gaps: negative when colder. Days follow the browser's time zone.
 */
export const normalGaps = (
  data: Pick<StatsData, 'weather'> & Partial<Pick<StatsData, 'normals'>>,
  now = new Date(),
) => {
  const normals = new Map(
    (data.normals ?? []).map(({ siteId, day, temperature }) => [`${siteId}:${day}`, temperature]),
  );
  const days = new Map<string, { siteId: number; date: Date; sum: number; hours: number }>();
  for (const hour of data.weather) {
    const temperature = hour.areaTemperature ?? hour.temperature;
    if (temperature === null) continue;
    const date = new Date(hour.time);
    const key = dayKey(hour.siteId, date);
    const day = days.get(key) ?? { siteId: hour.siteId, date, sum: 0, hours: 0 };
    day.sum += temperature;
    day.hours++;
    days.set(key, day);
  }

  const gaps = new Map<string, number>();
  for (const [key, { siteId, date, sum, hours }] of days) {
    const end = new Date(date);
    end.setHours(24, 0, 0, 0);
    const normal = normals.get(`${siteId}:${calendarDay(date)}`);
    if (normal === undefined || hours < MIN_DAY_HOURS || end > now) continue;
    gaps.set(key, sum / hours - normal);
  }
  const values = [...gaps.values()];
  return {
    days: gaps,
    mean: values.length ? values.reduce((total, gap) => total + gap, 0) / values.length : null,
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
