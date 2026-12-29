import { and, desc, eq, gte, inArray, lt, max, min } from 'drizzle-orm';
import type { SiteWeatherStation, StationSummary, WeatherStationChoice } from '../../shared/utils/integrations';
import type { Translate } from '../../shared/utils/locale';
import { siteTable, visitTable, weatherStationReadingTable, weatherStationTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { TranslatedError } from './i18n';
import { storedError, storedErrorMessage } from './integrations/store';
import { WEATHER_SOURCES, weatherSource } from './weather-sources';
import { reportFailure } from './jobs';
import { DAY } from '../../shared/utils/time';
import { consola } from 'consola';

const logger = consola.withTag('weather-station');

// Local weather stations linked to sites: their readings are fetched every 10 minutes and replace Open-Meteo's
// values for the fields they measure (see `weather.ts`).

// Like Open-Meteo: a newly linked station catches up on the site's visits, 92 days at most.
const MAX_PAST = 92 * DAY;
// The latest period may still change: it is fetched again.
const OVERLAP = 60 * 60 * 1000;

type StationRow = typeof weatherStationTable.$inferSelect;

/** The stations the connected services offer. A service that fails does not hide the others. */
export const listStationChoices = async (): Promise<WeatherStationChoice[]> => {
  const choices: WeatherStationChoice[] = [];
  for (const source of Object.values(WEATHER_SOURCES)) {
    if (!source.isConnected()) continue;
    try {
      choices.push(...(await source.listStations()).map(({ config: _, ...choice }) => choice));
    } catch (error) {
      logger.warn(`${source.provider}: ${(error as Error).message}`);
    }
  }
  return choices;
};

const toSiteStation = (row: StationRow, t: Translate): SiteWeatherStation => ({
  provider: row.provider,
  id: row.externalId,
  name: row.name,
  fields: weatherSource(row.provider)?.fieldsOf(row.config) ?? [],
  lastReadingAt: row.lastReadingAt?.toISOString() ?? null,
  lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
  lastError: storedErrorMessage(row.lastError, t),
});

/** The station of each site, by site id. */
export const siteStations = (t: Translate) =>
  new Map(
    useDrizzle()
      .select()
      .from(weatherStationTable)
      .all()
      .map(row => [row.siteId, toSiteStation(row, t)]),
  );

/** The stations of a service linked to sites, each with its latest reading, for the service's page in the settings. */
export const stationSummaries = (provider: string, t: Translate): StationSummary[] => {
  const db = useDrizzle();
  return db
    .select({ station: weatherStationTable, siteName: siteTable.name })
    .from(weatherStationTable)
    .innerJoin(siteTable, eq(siteTable.id, weatherStationTable.siteId))
    .where(eq(weatherStationTable.provider, provider))
    .orderBy(siteTable.name)
    .all()
    .map(({ station, siteName }) => {
      const latest = db
        .select()
        .from(weatherStationReadingTable)
        .where(eq(weatherStationReadingTable.stationId, station.id))
        .orderBy(desc(weatherStationReadingTable.time))
        .limit(1)
        .get();
      return {
        siteId: station.siteId,
        siteName,
        name: station.name,
        lastError: storedErrorMessage(station.lastError, t),
        reading: latest
          ? {
              at: latest.time.toISOString(),
              temperature: latest.temperature,
              humidity: latest.humidity,
              precipitation: latest.precipitation,
              windSpeed: latest.windSpeed,
            }
          : null,
      };
    });
};

const stationOf = (siteId: number) =>
  useDrizzle().select().from(weatherStationTable).where(eq(weatherStationTable.siteId, siteId)).get();

/**
 * Links a station to a site (replacing the previous one), or unlinks it with `null`. The station must be one the
 * connected service offers; its readings are then fetched in the background.
 */
export const linkStation = async (siteId: number, choice: { provider: string; id: string } | null) => {
  const db = useDrizzle();
  if (!choice) {
    db.delete(weatherStationTable).where(eq(weatherStationTable.siteId, siteId)).run();
    return null;
  }

  const source = weatherSource(choice.provider);
  if (!source?.isConnected()) throw new TranslatedError('errors.stationUnavailable');
  const offer = (await source.listStations()).find(station => station.id === choice.id);
  if (!offer) throw new TranslatedError('errors.stationUnavailable');

  const current = stationOf(siteId);
  // The same station keeps its readings.
  if (current?.provider === offer.provider && current.externalId === offer.id) {
    // Modules added or removed since: the new list is kept.
    db.update(weatherStationTable)
      .set({ config: offer.config, name: offer.name })
      .where(eq(weatherStationTable.id, current.id))
      .run();
    return current;
  }
  db.delete(weatherStationTable).where(eq(weatherStationTable.siteId, siteId)).run();
  const station = db
    .insert(weatherStationTable)
    .values({
      siteId,
      provider: offer.provider,
      externalId: offer.id,
      config: offer.config,
      name: offer.name,
      createdAt: new Date(),
    })
    .returning()
    .get();
  refreshStation(station).catch(() => {});
  return station;
};

/**
 * Fetches a station's new readings: since the last one (an hour before, the latest period may have changed), or the
 * first time since the site's oldest visit (92 days at most). Its failure is kept on the station, for the settings.
 */
export const refreshStation = async (station: StationRow, now = new Date()) => {
  const db = useDrizzle();
  try {
    const source = weatherSource(station.provider);
    if (!source) throw new TranslatedError('errors.stationUnavailable');
    if (!source.isConnected()) throw new TranslatedError('errors.stationNotConnected');

    const oldestVisit = db
      .select({ at: min(visitTable.startedAt) })
      .from(visitTable)
      .where(eq(visitTable.siteId, station.siteId))
      .get()?.at;
    const floor = now.getTime() - MAX_PAST;
    const from = station.lastReadingAt
      ? station.lastReadingAt.getTime() - OVERLAP
      : Math.min(oldestVisit?.getTime() ?? now.getTime() - 2 * DAY, now.getTime() - 2 * DAY);

    const readings = await source.fetchReadings(station.config, new Date(Math.max(from, floor)), now);
    db.transaction(tx => {
      for (const { time, ...values } of readings) {
        tx.insert(weatherStationReadingTable)
          .values({ stationId: station.id, time, ...values })
          .onConflictDoUpdate({
            target: [weatherStationReadingTable.stationId, weatherStationReadingTable.time],
            set: values,
          })
          .run();
      }
      const latest = tx
        .select({ at: max(weatherStationReadingTable.time) })
        .from(weatherStationReadingTable)
        .where(eq(weatherStationReadingTable.stationId, station.id))
        .get()?.at;
      tx.update(weatherStationTable)
        .set({ lastReadingAt: latest ?? null, lastSuccessAt: now, lastError: null })
        .where(eq(weatherStationTable.id, station.id))
        .run();
    });
    return readings.length;
  } catch (error) {
    db.update(weatherStationTable)
      .set({ lastError: storedError(error) })
      .where(eq(weatherStationTable.id, station.id))
      .run();
    throw error;
  }
};

/** Every linked station; one failing does not stop the others, nor Open-Meteo. */
export const refreshStations = async () => {
  let readings = 0;
  for (const station of useDrizzle().select().from(weatherStationTable).all()) {
    try {
      readings += await refreshStation(station);
    } catch (error) {
      reportFailure(error, station.name);
      logger.warn(`${station.name}: ${(error as Error).message}`);
    }
  }
  return readings;
};

/** A station's readings over a period, with what is needed to merge them: provider, fields, period. */
export const stationReadings = (from: Date, to: Date, siteIds?: number[]) => {
  const db = useDrizzle();
  const stations = db
    .select()
    .from(weatherStationTable)
    .where(siteIds ? inArray(weatherStationTable.siteId, siteIds) : undefined)
    .all()
    .flatMap(station => {
      const source = weatherSource(station.provider);
      return source ? [{ ...station, period: source.period, fields: source.fieldsOf(station.config) }] : [];
    });
  if (!stations.length) return [];

  const rows = db
    .select()
    .from(weatherStationReadingTable)
    .where(
      and(
        inArray(
          weatherStationReadingTable.stationId,
          stations.map(station => station.id),
        ),
        gte(weatherStationReadingTable.time, from),
        lt(weatherStationReadingTable.time, to),
      ),
    )
    .orderBy(weatherStationReadingTable.time)
    .all();
  return stations.map(station => ({ station, readings: rows.filter(row => row.stationId === station.id) }));
};
