import { and, eq, gte, isNotNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { type ClimateNormal, NORMAL_PERIOD } from '../../shared/utils/climate';
import { areaCoordinate } from '../../shared/utils/site';
import { climateNormalTable, siteTable, weatherTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { reportFailure } from './jobs';
import { consola } from 'consola';

const logger = consola.withTag('climate-normal');

// Open-Meteo's historical API (ERA5 reanalysis and its finer ERA5-Land, https://open-meteo.com/en/docs/historical-weather-api):
// free and keyless for non-commercial use, like the forecast. Thirty years of a single daily variable weigh about
// 80 calls of the 10,000 a day allowed, once per site.
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
/** Days on each side of a calendar day that its normal is averaged over. */
const HALF_WINDOW = 7;

const archiveSchema = z.object({
  daily: z.object({ time: z.array(z.string()), temperature_2m_mean: z.array(z.number().nullable()) }),
});

// The 366 calendar days in order, 29 February included (2000 is a leap year).
const CALENDAR = Array.from({ length: 366 }, (_, index) => {
  const date = new Date(Date.UTC(2000, 0, 1 + index));
  return (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
});
const CALENDAR_INDEX = new Map(CALENDAR.map((day, index) => [day, index]));

/**
 * The normal of each calendar day from daily mean temperatures (`YYYY-MM-DD`): the mean of all the days within a week
 * of it, every year, so that one cold spell does not stand out in the curve. 29 February has its own normal, drawn
 * mostly from its neighbors.
 */
export const normalsOf = (days: { date: string; temperature: number | null }[]) => {
  const byDay = CALENDAR.map(() => ({ sum: 0, count: 0 }));
  for (const { date, temperature } of days) {
    const index = CALENDAR_INDEX.get(Number(date.slice(5, 7)) * 100 + Number(date.slice(8, 10)));
    if (temperature === null || index === undefined) continue;
    byDay[index]!.sum += temperature;
    byDay[index]!.count++;
  }
  return CALENDAR.flatMap((day, index) => {
    let sum = 0;
    let count = 0;
    for (let offset = -HALF_WINDOW; offset <= HALF_WINDOW; offset++) {
      const around = byDay[(index + offset + CALENDAR.length) % CALENDAR.length]!;
      sum += around.sum;
      count += around.count;
    }
    return count ? [{ day, temperature: Math.round((sum / count) * 100) / 100 }] : [];
  });
};

/** The normals around a position, from the daily means of the reference period in its local days. */
export const fetchNormals = async (latitude: number, longitude: number) => {
  const url = new URL(ARCHIVE_URL);
  url.search = new URLSearchParams({
    latitude: String(areaCoordinate(latitude)),
    longitude: String(areaCoordinate(longitude)),
    start_date: `${NORMAL_PERIOD.from}-01-01`,
    end_date: `${NORMAL_PERIOD.to}-12-31`,
    daily: 'temperature_2m_mean',
    timezone: 'auto',
  }).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const { daily } = archiveSchema.parse(await response.json());
  return normalsOf(daily.time.map((date, index) => ({ date, temperature: daily.temperature_2m_mean[index] ?? null })));
};

type Position = { id: number; latitude: number | null; longitude: number | null };

/** Fetches the normals of a placed site that has none yet. Returns how many days were stored. */
export const refreshSiteNormals = async (site: Position) => {
  if (site.latitude === null || site.longitude === null) return 0;
  const db = useDrizzle();
  const known = db
    .select({ day: climateNormalTable.day })
    .from(climateNormalTable)
    .where(eq(climateNormalTable.siteId, site.id))
    .get();
  if (known) return 0;

  const normals = await fetchNormals(site.latitude, site.longitude);
  db.transaction(tx => {
    for (const normal of normals) {
      tx.insert(climateNormalTable)
        .values({ siteId: site.id, ...normal })
        .onConflictDoUpdate({ target: [climateNormalTable.siteId, climateNormalTable.day], set: normal })
        .run();
    }
  });
  return normals.length;
};

/** The normals of placed sites that miss them; a failing site does not stop the others. */
export const refreshNormals = async () => {
  const sites = useDrizzle()
    .select()
    .from(siteTable)
    .where(and(isNotNull(siteTable.latitude), isNotNull(siteTable.longitude)))
    .all();
  let days = 0;
  for (const site of sites) {
    try {
      days += await refreshSiteNormals(site);
    } catch (error) {
      reportFailure(error, site.name);
      logger.warn(`${site.name}: ${(error as Error).message}`);
    }
  }
  return days;
};

/** The normals of one site, or of all. */
export const siteNormals = (siteId?: number): ClimateNormal[] =>
  useDrizzle()
    .select()
    .from(climateNormalTable)
    .where(siteId ? eq(climateNormalTable.siteId, siteId) : undefined)
    .orderBy(climateNormalTable.siteId, climateNormalTable.day)
    .all();

/** The normal of a site on a calendar day (month × 100 + day), if known. */
export const normalOn = (siteId: number, day: number) =>
  useDrizzle()
    .select({ temperature: climateNormalTable.temperature })
    .from(climateNormalTable)
    .where(and(eq(climateNormalTable.siteId, siteId), eq(climateNormalTable.day, day)))
    .get()?.temperature ?? null;

/**
 * The mean temperature of a site between two times, from Open-Meteo alone (observed, then forecast), as the normals
 * are: a station in a garden measures its own corner, warmer or cooler than the area.
 */
export const meanTemperature = (siteId: number, from: Date, to: Date) => {
  const rows = useDrizzle()
    .select({ temperature: weatherTable.temperature })
    .from(weatherTable)
    .where(and(eq(weatherTable.siteId, siteId), gte(weatherTable.time, from), lt(weatherTable.time, to)))
    .all()
    .flatMap(({ temperature }) => (temperature === null ? [] : [temperature]));
  return rows.length ? rows.reduce((sum, value) => sum + value, 0) / rows.length : null;
};
