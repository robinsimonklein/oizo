import { and, eq, gte, inArray, isNotNull, lt, min } from 'drizzle-orm';
import { siteTable, visitTable, weatherTable } from '../database/schema';
import { useDrizzle } from './drizzle';

// Open-Meteo: free and keyless for non-commercial use (https://open-meteo.com/en/terms). The forecast API
// also keeps the last 92 days, which is enough to catch up on the visits of a site just placed.
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const MAX_PAST_DAYS = 92;
const VARIABLES = ['temperature_2m', 'precipitation', 'snowfall', 'wind_speed_10m', 'cloud_cover', 'weather_code'];
// Open-Meteo has no cloud cover at 15 minutes: quarter-hour rows take the one of their hour.
const QUARTER_VARIABLES = ['temperature_2m', 'precipitation', 'snowfall', 'wind_speed_10m', 'weather_code'];
const QUARTER = 15 * 60 * 1000;
const HOUR = 4 * QUARTER;

type Position = { latitude: number | null; longitude: number | null };
export type WeatherHour = Omit<typeof weatherTable.$inferInsert, 'siteId'>;

type Series = Record<string, (number | null)[]>;
// eslint-disable-next-line no-unused-vars
const rowsOf = (series: Series, cloudCover?: (time: number) => number | null): WeatherHour[] =>
  series.time!.map((time, index) => ({
    time: new Date(time! * 1000),
    temperature: series.temperature_2m?.[index] ?? null,
    precipitation: series.precipitation?.[index] ?? null,
    snowfall: series.snowfall?.[index] ?? null,
    windSpeed: series.wind_speed_10m?.[index] ?? null,
    cloudCover: cloudCover ? cloudCover(time! * 1000) : (series.cloud_cover?.[index] ?? null),
    weatherCode: series.weather_code?.[index] ?? null,
  }));

/**
 * The weather known around a position: `pastDays` past days, and today. Every 15 minutes when Open-Meteo has
 * `minutely_15` data for the area, otherwise every hour.
 */
export const fetchWeather = async (latitude: number, longitude: number, pastDays: number): Promise<WeatherHour[]> => {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: VARIABLES.join(','),
    minutely_15: QUARTER_VARIABLES.join(','),
    past_days: String(Math.min(Math.max(pastDays, 1), MAX_PAST_DAYS)),
    forecast_days: '1',
    timeformat: 'unixtime',
    timezone: 'GMT',
  }).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const { hourly, minutely_15: quarters } = (await response.json()) as { hourly: Series; minutely_15?: Series };

  // Without 15-minute data (or with none that is filled in), the hourly series is all there is.
  if (!quarters?.time?.length || !quarters.temperature_2m?.some(value => value !== null)) return rowsOf(hourly);
  const clouds = new Map(hourly.time!.map((time, index) => [time! * 1000, hourly.cloud_cover?.[index] ?? null]));
  return rowsOf(quarters, time => clouds.get(Math.floor(time / HOUR) * HOUR) ?? null);
};

const DAY = 24 * HOUR;

/**
 * Updates the weather of a placed site. The first time, goes back to its oldest visit (92 days at most);
 * afterwards, the last two days are enough, and forecast hours are replaced by observed ones.
 */
export const refreshSiteWeather = async (site: Position & { id: number }, now = new Date()) => {
  if (site.latitude === null || site.longitude === null) return 0;

  const db = useDrizzle();
  const known = db
    .select({ at: min(weatherTable.time) })
    .from(weatherTable)
    .where(eq(weatherTable.siteId, site.id))
    .get();
  const oldestVisit = db
    .select({ at: min(visitTable.startedAt) })
    .from(visitTable)
    .where(eq(visitTable.siteId, site.id))
    .get();
  const needsFrom = oldestVisit?.at && (!known?.at || oldestVisit.at < known.at) ? oldestVisit.at : null;
  const pastDays = needsFrom ? Math.ceil((now.getTime() - needsFrom.getTime()) / DAY) + 1 : 2;

  const hours = await fetchWeather(site.latitude, site.longitude, pastDays);
  db.transaction(tx => {
    for (const hour of hours) {
      tx.insert(weatherTable)
        .values({ siteId: site.id, ...hour })
        .onConflictDoUpdate({ target: [weatherTable.siteId, weatherTable.time], set: hour })
        .run();
    }
  });
  return hours.length;
};

/** All placed sites; a failing site does not stop the others. */
export const refreshWeather = async () => {
  const sites = useDrizzle()
    .select()
    .from(siteTable)
    .where(and(isNotNull(siteTable.latitude), isNotNull(siteTable.longitude)))
    .all();
  let hours = 0;
  for (const site of sites) {
    try {
      hours += await refreshSiteWeather(site);
    } catch (error) {
      console.warn(`[weather] ${site.name}: ${(error as Error).message}`);
    }
  }
  return hours;
};

/** The site has moved: its past weather is no longer valid, it is fetched again in the background. */
export const updateWeatherIfMoved = (before: Position | undefined, site: Position & { id: number; name: string }) => {
  if (before?.latitude === site.latitude && before?.longitude === site.longitude) return;
  useDrizzle().delete(weatherTable).where(eq(weatherTable.siteId, site.id)).run();
  refreshSiteWeather(site).catch(error => console.warn(`[weather] ${site.name}: ${(error as Error).message}`));
};

/**
 * The weather hours of a period, for one site or all. Quarter-hour rows are merged into their hour: mean temperature,
 * wind and cloud cover, total rain and snow, and the most severe weather code.
 */
export const weatherBetween = (from: Date, to: Date, siteId?: number) => {
  const rows = useDrizzle()
    .select()
    .from(weatherTable)
    .where(
      and(
        gte(weatherTable.time, from),
        lt(weatherTable.time, to),
        siteId ? eq(weatherTable.siteId, siteId) : undefined,
      ),
    )
    .orderBy(weatherTable.time)
    .all();

  const hours = new Map<string, (typeof rows)[number][]>();
  for (const row of rows) {
    const key = `${row.siteId}:${Math.floor(row.time.getTime() / HOUR)}`;
    hours.set(key, [...(hours.get(key) ?? []), row]);
  }
  // eslint-disable-next-line no-unused-vars
  const values = (group: typeof rows, pick: (row: (typeof rows)[number]) => number | null) =>
    group.flatMap(row => (pick(row) === null ? [] : [pick(row)!]));
  const sum = (list: number[]) => (list.length ? list.reduce((total, value) => total + value, 0) : null);
  const mean = (list: number[]) => (list.length ? list.reduce((total, value) => total + value, 0) / list.length : null);

  return [...hours.values()].map(group => ({
    siteId: group[0]!.siteId,
    time: new Date(Math.floor(group[0]!.time.getTime() / HOUR) * HOUR),
    temperature: mean(values(group, row => row.temperature)),
    // Only a single row is a whole hour: its values already are the hour's.
    precipitation: group.length === 1 ? group[0]!.precipitation : sum(values(group, row => row.precipitation)),
    snowfall: group.length === 1 ? group[0]!.snowfall : sum(values(group, row => row.snowfall)),
    windSpeed: mean(values(group, row => row.windSpeed)),
    cloudCover: mean(values(group, row => row.cloudCover)),
    weatherCode: values(group, row => row.weatherCode).reduce<number | null>(
      (worst, code) => Math.max(worst ?? code, code),
      null,
    ),
  }));
};

/** The weather at the quarter hour a visit starts, or at its hour when only hourly data is known. */
export const weatherAt = (siteId: number, at: Date) => {
  const quarter = new Date(Math.floor(at.getTime() / QUARTER) * QUARTER);
  const hour = new Date(Math.floor(at.getTime() / HOUR) * HOUR);
  const rows = useDrizzle()
    .select()
    .from(weatherTable)
    .where(and(eq(weatherTable.siteId, siteId), inArray(weatherTable.time, [quarter, hour])))
    .all();
  return rows.find(row => row.time.getTime() === quarter.getTime()) ?? rows[0] ?? null;
};
