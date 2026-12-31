import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteTable, visitTable, weatherTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { refreshSiteWeather, updateWeatherIfMoved, weatherAt, weatherBetween } from '../../server/utils/weather';
import { firstBirdAfterSunrise, type StatsData } from '../../shared/utils/stats';
import { weatherAffluence } from '../../shared/utils/stats-weather';
import { formatGap } from '../../shared/utils/format';
import { isDaylight, sunDay, sunMoment, sunMomentLabel } from '../../shared/utils/sun';
import { precipitationOf, skyOf, temperatureBand, temperatureBandLabel } from '../../shared/utils/weather';
import { translator } from '../../server/utils/i18n';
import { emptyDatabase, plain } from '../helpers';

// Uplengen, in Lower Saxony: on 9 December 2026, the sun rises around 8:35 and sets around 16:10 (Paris time).
const UPLENGEN = { latitude: 53.3053, longitude: 7.7365 };
const DAY = new Date('2026-12-09T12:00:00');
const HOUR = 60 * 60 * 1000;

describe('soleil', () => {
  it('donne le lever et le coucher du jour', () => {
    const { sunrise, sunset } = sunDay(DAY, UPLENGEN.latitude, UPLENGEN.longitude)!;
    expect(sunrise.getHours()).toBe(8);
    expect(sunset.getHours()).toBe(16);
    expect(isDaylight(DAY, UPLENGEN.latitude, UPLENGEN.longitude)).toBe(true);
    expect(isDaylight(new Date('2026-12-09T03:00:00'), UPLENGEN.latitude, UPLENGEN.longitude)).toBe(false);
  });

  it('situe une arrivée par rapport au lever ou au coucher', () => {
    const { sunrise, sunset } = sunDay(DAY, UPLENGEN.latitude, UPLENGEN.longitude)!;
    const moment = (offset: number, from: Date) =>
      sunMoment(new Date(from.getTime() + offset * 60_000), UPLENGEN.latitude, UPLENGEN.longitude)!;
    const label = (offset: number, from: Date, locale: 'fr' | 'en' = 'fr') =>
      plain(sunMomentLabel(locale, translator(locale), moment(offset, from)));

    expect(moment(25, sunrise)).toEqual({ phase: 'day', event: 'sunrise', relation: 'after', minutes: 25 });
    expect(moment(-70, sunset)).toMatchObject({ phase: 'day', event: 'sunset', relation: 'before', minutes: 70 });
    expect(moment(-15, sunrise)).toMatchObject({ phase: 'night', event: 'sunrise', relation: 'before' });
    expect(label(25, sunrise)).toBe('25 min après le lever du soleil');
    expect(label(-70, sunset)).toBe('1 h 10 min avant le coucher du soleil');
    expect(label(-15, sunrise)).toBe('15 min avant le lever du soleil');
    expect(label(120, sunset)).toBe('2 h après le coucher du soleil');
    expect(label(25, sunrise, 'en')).toBe('25 mins after sunrise');
    expect(label(120, sunset, 'en')).toBe('2 hrs after sunset');
  });

  it('change de repère au milieu de la nuit, pas à minuit', () => {
    // Sunset around 16:12, sunrise the next day around 8:34: the middle of the night is past midnight, around 0:23.
    const at = (time: string) => sunMoment(new Date(time), UPLENGEN.latitude, UPLENGEN.longitude)!;
    expect(at('2026-12-09T23:30:00')).toMatchObject({ phase: 'night', event: 'sunset', relation: 'after' });
    expect(at('2026-12-10T00:10:00')).toMatchObject({ phase: 'night', event: 'sunset', relation: 'after' });
    expect(at('2026-12-10T00:40:00')).toMatchObject({ phase: 'night', event: 'sunrise', relation: 'before' });
    expect(at('2026-12-10T05:00:00')).toMatchObject({ phase: 'night', event: 'sunrise', relation: 'before' });
  });

  it('n’a ni lever ni coucher pendant la nuit polaire', () => {
    expect(sunDay(DAY, 80, 15)).toBeNull();
    expect(plain(formatGap('fr', 5))).toBe('5 min');
  });
});

describe('météo', () => {
  it('classe le temps qu’il fait', () => {
    expect(skyOf(61)?.kind).toBe('rain');
    expect(skyOf(null)).toBeNull();
    expect(precipitationOf({ precipitation: 0.4, snowfall: 0.2 })).toBe('snow');
    expect(precipitationOf({ precipitation: 0.4, snowfall: 0 })).toBe('rain');
    expect(precipitationOf({ precipitation: 0.05, snowfall: null })).toBe('dry');
    expect([temperatureBand(-3), temperatureBand(0), temperatureBand(12.5), temperatureBand(31)]).toEqual([0, 1, 3, 5]);
  });

  it('compte les visites par heure de jour selon la pluie et la température', () => {
    const hour = (time: string, precipitation: number, temperature: number) => ({
      siteId: 1,
      time: new Date(time).toISOString(),
      temperature,
      precipitation,
      snowfall: 0,
    });
    const data: Pick<StatsData, 'visits' | 'weather' | 'sites'> = {
      sites: [{ id: 1, ...UPLENGEN }],
      weather: [
        hour('2026-12-09T10:00:00', 0, 2),
        hour('2026-12-09T11:00:00', 0, 3),
        hour('2026-12-09T12:00:00', 1.2, 4),
        // At night: ignored.
        hour('2026-12-09T02:00:00', 0, -1),
      ],
      visits: ['10:05', '10:40', '11:20', '12:30', '02:15'].map(time => ({
        siteId: 1,
        speciesId: null,
        startedAt: new Date(`2026-12-09T${time}:00`).toISOString(),
        endedAt: null,
        birds: 1,
      })),
    };

    const { precipitation, temperature } = weatherAffluence(data, new Date('2026-12-09T18:00:00'));
    expect(precipitation).toEqual([
      { key: 'dry', hours: 2, visits: 3, perHour: 1.5 },
      { key: 'rain', hours: 1, visits: 1, perHour: 1 },
    ]);
    expect(temperature).toEqual([{ key: 1, hours: 3, visits: 4, perHour: 4 / 3 }]);
    expect(plain(temperatureBandLabel('fr', 1))).toBe('0–5 °C');
    expect(temperatureBandLabel('en', 0)).toBe('< 0°C');
  });

  it('donne l’heure habituelle du premier oiseau par rapport au lever', () => {
    const { sunrise } = sunDay(DAY, UPLENGEN.latitude, UPLENGEN.longitude)!;
    const visit = (minutes: number) => ({
      siteId: 1,
      speciesId: null,
      startedAt: new Date(sunrise.getTime() + minutes * 60_000).toISOString(),
      endedAt: null,
      birds: 1,
    });
    expect(firstBirdAfterSunrise({ sites: [{ id: 1, ...UPLENGEN }], visits: [visit(30), visit(12), visit(200)] })).toBe(
      12,
    );
    expect(firstBirdAfterSunrise({ sites: [], visits: [visit(30)] })).toBeNull();
  });
});

describe('météo des sites', () => {
  // What Open-Meteo answers: hours starting from `from`, and the requested parameters.
  const requests: URL[] = [];
  const answerOpenMeteo = (from: Date, hours: number, temperature: number) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL) => {
        requests.push(url);
        const times = Array.from({ length: hours }, (_, index) => (from.getTime() + index * HOUR) / 1000);
        return Response.json({
          hourly: {
            time: times,
            temperature_2m: times.map(() => temperature),
            precipitation: times.map(() => 0),
            snowfall: times.map(() => 0),
            wind_speed_10m: times.map(() => 12),
            cloud_cover: times.map(() => 80),
            weather_code: times.map(() => 3),
          },
        });
      }),
    );

  const newSite = () =>
    useDrizzle()
      .insert(siteTable)
      .values({ name: 'Mangeoire', type: 'feeder', ...UPLENGEN, createdAt: new Date() })
      .returning()
      .get();

  beforeEach(() => {
    emptyDatabase();
    requests.length = 0;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('remonte jusqu’à la plus ancienne visite, puis se contente des derniers jours', async () => {
    const site = newSite();
    const now = new Date('2026-12-09T12:30:00Z');
    useDrizzle()
      .insert(visitTable)
      .values({ siteId: site.id, startedAt: new Date('2026-11-29T09:10:00Z') })
      .run();

    answerOpenMeteo(new Date('2026-11-29T00:00:00Z'), 24, 4);
    await refreshSiteWeather(site, now);
    expect(requests[0]!.searchParams.get('past_days')).toBe('12');
    // Tomorrow's hours too, for the evening.
    expect(requests[0]!.searchParams.get('forecast_days')).toBe('2');
    expect(weatherAt(site.id, new Date('2026-11-29T09:10:00Z'))).toMatchObject({ temperature: 4, weatherCode: 3 });

    // Hours already known are replaced (a forecast becomes an observation).
    answerOpenMeteo(new Date('2026-11-29T00:00:00Z'), 24, 6);
    await refreshSiteWeather(site, now);
    expect(requests[1]!.searchParams.get('past_days')).toBe('2');
    expect(weatherAt(site.id, new Date('2026-11-29T09:10:00Z'))?.temperature).toBe(6);
  });

  it('uses 15-minute data when Open-Meteo has it, and merges quarters into hours for the stats', async () => {
    const site = newSite();
    const start = new Date('2026-12-09T09:00:00Z');
    const quarters = Array.from({ length: 8 }, (_, index) => (start.getTime() + index * 15 * 60_000) / 1000);
    const hours = [start.getTime() / 1000, start.getTime() / 1000 + 3600];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          hourly: { time: hours, cloud_cover: [70, 90] },
          minutely_15: {
            time: quarters,
            temperature_2m: quarters.map((_, index) => index),
            precipitation: quarters.map((_, index) => (index === 1 ? 0.4 : 0)),
            snowfall: quarters.map(() => 0),
            wind_speed_10m: quarters.map(() => 10),
            weather_code: quarters.map((_, index) => (index === 1 ? 61 : 3)),
          },
        }),
      ),
    );
    await refreshSiteWeather(site, new Date('2026-12-09T12:00:00Z'));

    expect(useDrizzle().select().from(weatherTable).all()).toHaveLength(8);
    // The quarter hour the visit starts in, not the hour.
    expect(weatherAt(site.id, new Date('2026-12-09T09:20:00Z'))).toMatchObject({
      temperature: 1,
      precipitation: 0.4,
      weatherCode: 61,
      cloudCover: 70,
    });
    expect(weatherAt(site.id, new Date('2026-12-09T10:50:00Z'))).toMatchObject({ temperature: 7, cloudCover: 90 });

    const [first, second] = weatherBetween(start, new Date('2026-12-09T11:00:00Z'), site.id);
    expect(first).toMatchObject({ temperature: 1.5, precipitation: 0.4, weatherCode: 61 });
    expect(second).toMatchObject({ temperature: 5.5, precipitation: 0, weatherCode: 3 });
  });

  it('oublie la météo d’un site déplacé', async () => {
    const site = newSite();
    answerOpenMeteo(new Date('2026-12-09T00:00:00Z'), 2, 4);
    await refreshSiteWeather(site);

    updateWeatherIfMoved(UPLENGEN, { ...site, latitude: 48.85 });
    expect(useDrizzle().select().from(weatherTable).where(eq(weatherTable.siteId, site.id)).all()).toHaveLength(0);
  });
});
