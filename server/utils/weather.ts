import { and, eq, gte, inArray, isNotNull, lt, min } from 'drizzle-orm';
import { z } from 'zod';
import { areaCoordinate } from '../../shared/utils/site';
import type { StationField, WeatherSourceName } from '../../shared/utils/weather';
import { climateNormalTable, siteTable, visitTable, weatherTable } from '../database/schema';
import { refreshSiteNormals } from './climate-normal';
import { useDrizzle } from './drizzle';
import { stationReadings } from './weather-stations';
import { reportFailure } from './jobs';
import { DAY, HOUR } from '../../shared/utils/time';
import { consola } from 'consola';

const logger = consola.withTag('weather');
const normalsLogger = consola.withTag('climate-normal');

// Open-Meteo: free and keyless for non-commercial use (https://open-meteo.com/en/terms). The forecast API
// also keeps the last 92 days, which is enough to catch up on the visits of a site just placed.
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const MAX_PAST_DAYS = 92;
const VARIABLES = [
  'temperature_2m',
  'relative_humidity_2m',
  'precipitation',
  'snowfall',
  'wind_speed_10m',
  'cloud_cover',
  'weather_code',
];
// Open-Meteo has no cloud cover at 15 minutes: quarter-hour rows take the one of their hour.
const QUARTER_VARIABLES = [
  'temperature_2m',
  'relative_humidity_2m',
  'precipitation',
  'snowfall',
  'wind_speed_10m',
  'weather_code',
];
const QUARTER = 15 * 60 * 1000;

type Position = { latitude: number | null; longitude: number | null };
export type WeatherHour = Omit<typeof weatherTable.$inferInsert, 'siteId'>;

// A series per variable, in the order of `time` (seconds).
const seriesSchema = z.object({ time: z.array(z.number()) }).catchall(z.array(z.number().nullable()));
type Series = z.infer<typeof seriesSchema>;
const forecastSchema = z.object({ hourly: seriesSchema, minutely_15: seriesSchema.optional() });
// eslint-disable-next-line no-unused-vars
const rowsOf = (series: Series, cloudCover?: (time: number) => number | null): WeatherHour[] =>
  series.time.map((time, index) => ({
    time: new Date(time * 1000),
    temperature: series.temperature_2m?.[index] ?? null,
    humidity: series.relative_humidity_2m?.[index] ?? null,
    precipitation: series.precipitation?.[index] ?? null,
    snowfall: series.snowfall?.[index] ?? null,
    windSpeed: series.wind_speed_10m?.[index] ?? null,
    cloudCover: cloudCover ? cloudCover(time * 1000) : (series.cloud_cover?.[index] ?? null),
    weatherCode: series.weather_code?.[index] ?? null,
  }));

/**
 * The weather known around a position: `pastDays` past days, today and tomorrow. Every 15 minutes when Open-Meteo has
 * `minutely_15` data for the area, otherwise every hour.
 */
export const fetchWeather = async (latitude: number, longitude: number, pastDays: number): Promise<WeatherHour[]> => {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: String(areaCoordinate(latitude)),
    longitude: String(areaCoordinate(longitude)),
    hourly: VARIABLES.join(','),
    minutely_15: QUARTER_VARIABLES.join(','),
    past_days: String(Math.min(Math.max(pastDays, 1), MAX_PAST_DAYS)),
    // Tomorrow too: in the evening, the hours to come are tomorrow's.
    forecast_days: '2',
    timeformat: 'unixtime',
    timezone: 'GMT',
  }).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const { hourly, minutely_15: quarters } = forecastSchema.parse(await response.json());

  // Without 15-minute data (or with none that is filled in), the hourly series is all there is.
  if (!quarters?.time.length || !quarters.temperature_2m?.some(value => value !== null)) return rowsOf(hourly);
  const clouds = new Map(hourly.time.map((time, index) => [time * 1000, hourly.cloud_cover?.[index] ?? null]));
  return rowsOf(quarters, time => clouds.get(Math.floor(time / HOUR) * HOUR) ?? null);
};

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
      reportFailure(error, site.name);
      logger.warn(`${site.name}: ${(error as Error).message}`);
    }
  }
  return hours;
};

/** The site has moved: its past weather and its normals are no longer valid, they are fetched again in the background. */
export const updateWeatherIfMoved = (before: Position | undefined, site: Position & { id: number; name: string }) => {
  if (before?.latitude === site.latitude && before?.longitude === site.longitude) return;
  useDrizzle().delete(weatherTable).where(eq(weatherTable.siteId, site.id)).run();
  useDrizzle().delete(climateNormalTable).where(eq(climateNormalTable.siteId, site.id)).run();
  refreshSiteWeather(site).catch(error => logger.warn(`${site.name}: ${(error as Error).message}`));
  refreshSiteNormals(site).catch(error => normalsLogger.warn(`${site.name}: ${(error as Error).message}`));
};

type WeatherRow = typeof weatherTable.$inferSelect;
type StationValues = Partial<Record<StationField, number | null>>;
/** Weather of a site at a time: Open-Meteo, with the fields of the site's station when it measured them. */
export type MergedWeather = Omit<WeatherRow, 'siteId'> & {
  siteId: number;
  sources: Partial<Record<StationField, WeatherSourceName>>;
  /** Open-Meteo's temperature, even where a station replaces it: the one to compare with the seasonal normal. */
  areaTemperature: number | null;
};

// eslint-disable-next-line no-unused-vars
const values = <Row>(group: Row[], pick: (row: Row) => number | null | undefined) =>
  group.flatMap(row => {
    const value = pick(row);
    return value === null || value === undefined ? [] : [value];
  });
const sum = (list: number[]) => (list.length ? list.reduce((total, value) => total + value, 0) : null);
const mean = (list: number[]) => (list.length ? list.reduce((total, value) => total + value, 0) / list.length : null);

/**
 * Open-Meteo's values, replaced field by field by the station's where it has one. A field the station does not
 * measure, or measured nothing for (module offline), keeps Open-Meteo's value.
 */
export const mergeWeather = (
  base: Omit<WeatherRow, 'siteId'> | null,
  station: { provider: string; fields: StationField[]; values: StationValues } | null,
  siteId: number,
  time: Date,
): MergedWeather | null => {
  const sources: MergedWeather['sources'] = {};
  const merged: MergedWeather = {
    time,
    temperature: null,
    humidity: null,
    precipitation: null,
    snowfall: null,
    windSpeed: null,
    cloudCover: null,
    weatherCode: null,
    ...base,
    siteId,
    sources,
    areaTemperature: base?.temperature ?? null,
  };
  let replaced = false;
  for (const field of station?.fields ?? []) {
    const value = station!.values[field];
    if (value === null || value === undefined) continue;
    merged[field] = value;
    sources[field] = station!.provider;
    replaced = true;
  }
  return base || replaced ? merged : null;
};

/** Means of the station's readings in an hour, and the hour's precipitation (from the mean per period). */
const stationHour = (readings: StationValues[], period: number): StationValues => {
  const precipitation = mean(values(readings, row => row.precipitation));
  return {
    temperature: mean(values(readings, row => row.temperature)),
    humidity: mean(values(readings, row => row.humidity)),
    windSpeed: mean(values(readings, row => row.windSpeed)),
    precipitation: precipitation === null ? null : (precipitation * HOUR) / period,
  };
};

/**
 * The weather hours of a period, for one site or all. Quarter-hour rows are merged into their hour: mean temperature,
 * humidity, wind and cloud cover, total rain and snow, and the most severe weather code. The site's station, if it
 * has one, gives the hour's value of the fields it measures.
 */
export const weatherBetween = (from: Date, to: Date, siteId?: number): MergedWeather[] => {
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

  const hourOf = (time: Date) => Math.floor(time.getTime() / HOUR) * HOUR;
  const hours = new Map<string, WeatherRow[]>();
  for (const row of rows) {
    const key = `${row.siteId}:${hourOf(row.time)}`;
    hours.set(key, [...(hours.get(key) ?? []), row]);
  }
  const base = new Map(
    [...hours].map(([key, group]) => [
      key,
      {
        time: new Date(hourOf(group[0]!.time)),
        temperature: mean(values(group, row => row.temperature)),
        humidity: mean(values(group, row => row.humidity)),
        // Only a single row is a whole hour: its values already are the hour's.
        precipitation: group.length === 1 ? group[0]!.precipitation : sum(values(group, row => row.precipitation)),
        snowfall: group.length === 1 ? group[0]!.snowfall : sum(values(group, row => row.snowfall)),
        windSpeed: mean(values(group, row => row.windSpeed)),
        cloudCover: mean(values(group, row => row.cloudCover)),
        weatherCode: values(group, row => row.weatherCode).reduce<number | null>(
          (worst, code) => Math.max(worst ?? code, code),
          null,
        ),
      },
    ]),
  );

  // The stations' readings, by site and hour.
  const stations = new Map<string, { provider: string; fields: StationField[]; values: StationValues }>();
  for (const { station, readings } of stationReadings(from, to, siteId ? [siteId] : undefined)) {
    const byHour = new Map<number, typeof readings>();
    for (const reading of readings)
      byHour.set(hourOf(reading.time), [...(byHour.get(hourOf(reading.time)) ?? []), reading]);
    for (const [hour, group] of byHour)
      stations.set(`${station.siteId}:${hour}`, {
        provider: station.provider,
        fields: station.fields,
        values: stationHour(group, station.period),
      });
  }

  return [...new Set([...base.keys(), ...stations.keys()])]
    .flatMap(key => {
      const [site, hour] = key.split(':').map(Number) as [number, number];
      const merged = mergeWeather(base.get(key) ?? null, stations.get(key) ?? null, site, new Date(hour));
      return merged ? [merged] : [];
    })
    .sort((a, b) => a.time.getTime() - b.time.getTime() || a.siteId - b.siteId);
};

/**
 * The weather at the quarter hour a visit starts, or at its hour when only hourly data is known, with the reading of
 * the site's station whose period contains that time.
 */
export const weatherAt = (siteId: number, at: Date): MergedWeather | null => {
  const quarter = new Date(Math.floor(at.getTime() / QUARTER) * QUARTER);
  const hour = new Date(Math.floor(at.getTime() / HOUR) * HOUR);
  const rows = useDrizzle()
    .select()
    .from(weatherTable)
    .where(and(eq(weatherTable.siteId, siteId), inArray(weatherTable.time, [quarter, hour])))
    .all();
  const row = rows.find(item => item.time.getTime() === quarter.getTime()) ?? rows[0] ?? null;
  const rowPeriod =
    row && row.time.getTime() === quarter.getTime() && quarter.getTime() !== hour.getTime() ? QUARTER : HOUR;

  // A reading stands for the period centered on its time: the nearest one, if `at` falls within it.
  const [found] = stationReadings(new Date(at.getTime() - HOUR), new Date(at.getTime() + HOUR), [siteId]);
  const nearest = found?.readings
    .filter(reading => Math.abs(reading.time.getTime() - at.getTime()) <= found.station.period / 2)
    .sort((a, b) => Math.abs(a.time.getTime() - at.getTime()) - Math.abs(b.time.getTime() - at.getTime()))[0];
  const station = nearest && {
    provider: found.station.provider,
    fields: found.station.fields,
    values: {
      ...nearest,
      // Rain over the station's period, brought to that of the Open-Meteo row it replaces.
      precipitation:
        nearest.precipitation === null
          ? null
          : (nearest.precipitation * (row ? rowPeriod : found.station.period)) / found.station.period,
    },
  };

  return mergeWeather(row, station ?? null, siteId, row?.time ?? at);
};
