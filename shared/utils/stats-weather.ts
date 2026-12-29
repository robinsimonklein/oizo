import { ANOMALY_BAND_KEYS, type AnomalyBand, anomalyBand, calendarDay } from './climate';
import { isDaylight } from './sun';
import { type Precipitation, precipitationOf, TEMPERATURE_BANDS, temperatureBand } from './weather';
import { HOUR } from './time';
import type { StatsData } from './stats';

// How the weather weighs on the visits of a period, and how far its days were from the seasonal normal.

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
