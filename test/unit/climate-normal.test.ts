import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteTable, weatherTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import {
  meanTemperature,
  normalOn,
  normalsOf,
  refreshSiteNormals,
  siteNormals,
} from '../../server/utils/climate-normal';
import { anomalyBand, anomalyKind, calendarDay } from '../../shared/utils/climate';
import type { StatsData } from '../../shared/utils/stats';
import { normalGaps, weatherAffluence } from '../../shared/utils/stats-weather';
import { emptyDatabase } from '../helpers';

const UPLENGEN = { latitude: 53.3053, longitude: 7.7365 };
const HOUR = 60 * 60 * 1000;

/** Every day of `years`, with a temperature drawn from its date. */
const days = (years: number[], temperature: (_date: Date) => number | null) =>
  years.flatMap(year => {
    const list = [];
    for (
      let date = new Date(Date.UTC(year, 0, 1));
      date.getUTCFullYear() === year;
      date.setUTCDate(date.getUTCDate() + 1)
    )
      list.push({ date: date.toISOString().slice(0, 10), temperature: temperature(date) });
    return list;
  });

describe('seasonal normals', () => {
  it('averages each calendar day with the week around it, every year', () => {
    // 1 °C in 1992, 3 °C in 1996: the normal is 2 °C everywhere, 29 February included.
    const normals = normalsOf(days([1992, 1996], date => (date.getUTCFullYear() === 1992 ? 1 : 3)));
    expect(normals).toHaveLength(366);
    expect(new Set(normals.map(({ temperature }) => temperature))).toEqual(new Set([2]));
    expect(normals.find(({ day }) => day === 229)).toEqual({ day: 229, temperature: 2 });
  });

  it('smooths a single day out, across the new year too', () => {
    // One day at 15 °C among days at 0 °C: spread over the 15 days of its window.
    const normals = new Map(
      normalsOf(days([1991], date => (date.getUTCMonth() === 0 && date.getUTCDate() === 1 ? 15 : 0))).map(
        ({ day, temperature }) => [day, temperature],
      ),
    );
    expect(normals.get(101)).toBe(1);
    expect(normals.get(1225)).toBe(1);
    expect(normals.get(1224)).toBe(0);
    expect(normals.get(108)).toBe(1);
    expect(normals.get(109)).toBe(0);
  });

  it('skips missing values', () => {
    expect(normalsOf([{ date: '1991-06-01', temperature: null }])).toEqual([]);
  });

  it('names calendar days and gaps', () => {
    expect(calendarDay(new Date(2026, 11, 21, 23, 30))).toBe(1221);
    expect(calendarDay(new Date(2026, 0, 1))).toBe(101);
    expect([anomalyBand(-6), anomalyBand(-2), anomalyBand(0.5), anomalyBand(1), anomalyBand(5)]).toEqual([
      'muchColder',
      'colder',
      'near',
      'warmer',
      'muchWarmer',
    ]);
    expect([anomalyKind(-1.2), anomalyKind(-0.9), anomalyKind(1)]).toEqual(['below', 'near', 'above']);
  });
});

describe('normals of a site', () => {
  const requests: URL[] = [];
  beforeEach(() => {
    emptyDatabase();
    requests.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL) => {
        requests.push(url);
        const list = days([1991, 1992], () => 4);
        return Response.json({
          daily: {
            time: list.map(({ date }) => date),
            temperature_2m_mean: list.map(({ temperature }) => temperature),
          },
        });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const newSite = (position: { latitude: number | null; longitude: number | null } = UPLENGEN) =>
    useDrizzle()
      .insert(siteTable)
      .values({ name: 'Feeder', type: 'feeder', ...position, createdAt: new Date() })
      .returning()
      .get();

  it('fetches 1991–2020 once, in the local days of the area', async () => {
    const site = newSite();
    expect(await refreshSiteNormals(site)).toBe(366);
    expect(await refreshSiteNormals(site)).toBe(0);
    expect(requests).toHaveLength(1);
    const query = requests[0]!.searchParams;
    expect(query.get('start_date')).toBe('1991-01-01');
    expect(query.get('end_date')).toBe('2020-12-31');
    expect(query.get('daily')).toBe('temperature_2m_mean');
    expect(query.get('timezone')).toBe('auto');
    expect(query.get('latitude')).toBe('53.305');
    expect(normalOn(site.id, 1221)).toBe(4);
    expect(siteNormals(site.id)).toHaveLength(366);
  });

  it('leaves an unplaced site alone', async () => {
    expect(await refreshSiteNormals(newSite({ latitude: null, longitude: null }))).toBe(0);
    expect(requests).toHaveLength(0);
  });

  it('averages Open-Meteo’s temperature over a day, the forecast included', () => {
    const site = newSite();
    const from = new Date('2026-12-21T00:00:00Z');
    const db = useDrizzle();
    for (let hour = 0; hour < 24; hour++)
      db.insert(weatherTable)
        .values({ siteId: site.id, time: new Date(from.getTime() + hour * HOUR), temperature: hour < 12 ? 0 : 2 })
        .run();
    expect(meanTemperature(site.id, from, new Date(from.getTime() + 24 * HOUR))).toBe(1);
    expect(meanTemperature(site.id, new Date(from.getTime() + 24 * HOUR), new Date(from.getTime() + 48 * HOUR))).toBe(
      null,
    );
  });
});

describe('days against the normal', () => {
  // Two whole days on site 1 (local time): 9 December at 2 °C, 10 December at 9 °C, the normal 3 °C both days.
  const hours = (date: string, temperature: number, areaTemperature?: number) =>
    Array.from({ length: 24 }, (_, hour) => ({
      siteId: 1,
      time: new Date(`${date}T${String(hour).padStart(2, '0')}:00:00`).toISOString(),
      temperature,
      ...(areaTemperature !== undefined && { areaTemperature }),
      precipitation: 0,
      snowfall: 0,
    }));
  const data: Pick<StatsData, 'visits' | 'weather' | 'sites' | 'normals'> = {
    sites: [{ id: 1, ...UPLENGEN }],
    // On the 10th, a station reads 12 °C: the gap uses Open-Meteo's 9 °C.
    weather: [...hours('2026-12-09', 2), ...hours('2026-12-10', 12, 9), ...hours('2026-12-11', 3).slice(0, 10)],
    normals: [1209, 1210, 1211].map(day => ({ siteId: 1, day, temperature: 3 })),
    visits: ['2026-12-09T10:05', '2026-12-09T10:40', '2026-12-10T11:20'].map(time => ({
      siteId: 1,
      species: [],
      startedAt: new Date(`${time}:00`).toISOString(),
      endedAt: null,
      birds: 1,
    })),
  };
  const now = new Date('2026-12-11T10:00:00');

  it('gives the gap of each elapsed day, and their mean', () => {
    const { days: gaps, mean } = normalGaps(data, now);
    // The 11th is not over: left out.
    expect([...gaps.values()]).toEqual([-1, 6]);
    expect(mean).toBe(2.5);
    expect(normalGaps({ weather: data.weather }, now).mean).toBeNull();
  });

  it('counts visits per daylight hour by gap', () => {
    const { anomaly } = weatherAffluence(data, now);
    expect(anomaly.map(({ key, visits }) => [key, visits])).toEqual([
      ['near', 2],
      ['muchWarmer', 1],
    ]);
    expect(anomaly[0]!.hours).toBeGreaterThan(5);
    expect(weatherAffluence({ ...data, normals: [] }, now).anomaly).toEqual([]);
  });
});
