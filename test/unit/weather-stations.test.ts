import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteTable, weatherStationReadingTable, weatherStationTable, weatherTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { translator } from '../../server/utils/i18n';
import {
  connectNetatmo,
  netatmoAuthorizeUrl,
  netatmoGet,
  netatmoStatus,
  resetNetatmoRefresh,
  saveNetatmoCredentials,
} from '../../server/utils/integrations/netatmo';
import { readIntegration, writeIntegration } from '../../server/utils/integrations/store';
import {
  measuresSchema,
  netatmoSource,
  parseMeasures,
  parseStations,
  stationsDataSchema,
} from '../../server/utils/weather-sources/netatmo';
import { linkStation, refreshStation, siteStations, stationSummaries } from '../../server/utils/weather-stations';
import { mergeWeather, weatherAt, weatherBetween } from '../../server/utils/weather';
import { emptyDatabase } from '../helpers';

const REDIRECT = 'https://oizo.test/api/integrations/netatmo/callback';
const MINUTE = 60_000;

type Call = { url: URL; init?: RequestInit };
const calls: Call[] = [];
/** Answers each request with `answer(url, body)`, and keeps the requests. */
const answerFetch = (answer: (_url: URL, _body: URLSearchParams | null, _init?: RequestInit) => Response) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      const body = init?.body instanceof URLSearchParams ? init.body : null;
      return answer(url, body, init);
    }),
  );

const tokens = (suffix: string, expiresIn = 10_800) =>
  Response.json({ access_token: `access-${suffix}`, refresh_token: `refresh-${suffix}`, expires_in: expiresIn });

const connect = async () => {
  saveNetatmoCredentials({ clientId: 'app', clientSecret: 'secret' });
  const state = new URL(netatmoAuthorizeUrl(REDIRECT)).searchParams.get('state')!;
  answerFetch(() => tokens('1'));
  await connectNetatmo({ code: 'code', state });
  calls.length = 0;
};

const newSite = () =>
  useDrizzle()
    .insert(siteTable)
    .values({ name: 'Mangeoire', type: 'feeder', latitude: 53.3, longitude: 7.7, createdAt: new Date() })
    .returning()
    .get();

beforeEach(() => {
  emptyDatabase();
  calls.length = 0;
  resetNetatmoRefresh();
});
afterEach(() => vi.unstubAllGlobals());

describe('Netatmo connection', () => {
  it('sends the person to Netatmo with a state, then exchanges the code for tokens', async () => {
    saveNetatmoCredentials({ clientId: 'app', clientSecret: 'secret' });
    const url = new URL(netatmoAuthorizeUrl(REDIRECT));
    expect(url.origin + url.pathname).toBe('https://api.netatmo.com/oauth2/authorize');
    expect(url.searchParams.get('client_id')).toBe('app');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(url.searchParams.get('scope')).toBe('read_station');

    // A state that does not come from here is refused.
    await expect(connectNetatmo({ code: 'code', state: 'forged' })).rejects.toMatchObject({
      key: 'errors.netatmoState',
    });

    const state = new URL(netatmoAuthorizeUrl(REDIRECT)).searchParams.get('state')!;
    answerFetch(() => tokens('1'));
    await connectNetatmo({ code: 'code', state });
    const sent = Object.fromEntries(calls[0]!.init!.body as URLSearchParams);
    expect(sent).toMatchObject({
      grant_type: 'authorization_code',
      client_id: 'app',
      client_secret: 'secret',
      code: 'code',
      redirect_uri: REDIRECT,
    });

    const status = netatmoStatus(translator('en'), REDIRECT);
    expect(status).toMatchObject({ clientId: 'app', clientSecretSet: true, connected: true, lastError: null });
    expect(JSON.stringify(status)).not.toContain('secret');
    // The state is used once.
    await expect(connectNetatmo({ code: 'code', state })).rejects.toMatchObject({ key: 'errors.netatmoState' });
  });

  it('refreshes an expired token and keeps the new refresh token, which replaces the old one', async () => {
    await connect();
    writeIntegration('netatmo', { config: { expiresAt: Date.now() - MINUTE } });

    answerFetch((url, body) =>
      url.pathname === '/oauth2/token'
        ? tokens(body!.get('refresh_token') === 'refresh-1' ? '2' : 'wrong')
        : Response.json({ body: { devices: [] }, status: 'ok' }),
    );
    // Two calls at once refresh only once: a second refresh would use an invalidated token.
    await Promise.all([
      netatmoGet('getstationsdata', stationsDataSchema),
      netatmoGet('getstationsdata', stationsDataSchema),
    ]);
    expect(calls.filter(call => call.url.pathname === '/oauth2/token')).toHaveLength(1);
    expect(readIntegration<{ refreshToken: string }>('netatmo').config.refreshToken).toBe('refresh-2');
    const api = calls.filter(call => call.url.pathname === '/api/getstationsdata');
    expect(new Headers(api[0]!.init!.headers).get('authorization')).toBe('Bearer access-2');
  });

  it('refreshes once more when Netatmo says the token expired', async () => {
    await connect();
    answerFetch((url, _body, init) => {
      if (url.pathname === '/oauth2/token') return tokens('2');
      return new Headers(init!.headers).get('authorization') === 'Bearer access-1'
        ? Response.json({ error: { code: 3, message: 'Access token expired' } }, { status: 403 })
        : Response.json({ body: { devices: [] } });
    });
    await expect(netatmoGet('getstationsdata', stationsDataSchema)).resolves.toEqual({ devices: [] });
  });

  it('refuses an answer that is not the expected one', async () => {
    await connect();
    answerFetch(url => (url.pathname === '/oauth2/token' ? tokens('2') : Response.json({ body: { devices: 'none' } })));
    await expect(netatmoGet('getstationsdata', stationsDataSchema)).rejects.toMatchObject({
      key: 'errors.netatmoApi',
      params: { status: 200, message: 'unexpected answer' },
    });
  });

  it('asks to connect again when the refresh token is refused', async () => {
    await connect();
    writeIntegration('netatmo', { config: { expiresAt: 0 } });
    answerFetch(() => Response.json({ error: 'invalid_grant' }, { status: 400 }));

    await expect(netatmoGet('getstationsdata', stationsDataSchema)).rejects.toMatchObject({
      key: 'errors.netatmoReconnect',
    });
    const status = netatmoStatus(translator('en'), REDIRECT);
    expect(status.connected).toBe(false);
    expect(status.lastError).toContain('connect again');
    expect(netatmoStatus(translator('fr'), REDIRECT).lastError).toContain('reconnectez-vous');
  });

  it('forgets the tokens of another app', async () => {
    await connect();
    saveNetatmoCredentials({ clientId: 'other' });
    expect(netatmoStatus(translator('en'), REDIRECT)).toMatchObject({ connected: false, clientSecretSet: true });
  });
});

describe('Netatmo answers', () => {
  it('offers the station by its outdoor modules, not its indoor base', () => {
    // Shaped like a real answer: the base is the indoor module, and names the station.
    const stations = parseStations({
      devices: [
        {
          _id: '70:ee:50:00:00:01',
          type: 'NAMain',
          station_name: 'Salon (Intérieur)',
          home_name: 'Salon',
          module_name: 'Intérieur',
          modules: [
            { _id: '02:00:00:00:00:01', type: 'NAModule1', module_name: 'Extérieur' },
            // Unreachable for now (no `dashboard_data`): kept, it will report again.
            { _id: '05:00:00:00:00:01', type: 'NAModule3', module_name: 'Pluviomètre' },
            { _id: '03:00:00:00:00:01', type: 'NAModule4', module_name: 'Chambre' },
          ],
        },
        // Indoor only: nothing to say about the feeder's weather.
        { _id: '70:ee:50:00:00:02', type: 'NAMain', station_name: 'Bureau', modules: [] },
      ],
    });
    expect(stations).toEqual([
      {
        provider: 'netatmo',
        id: '70:ee:50:00:00:01',
        name: 'Salon · Extérieur, Pluviomètre',
        fields: ['temperature', 'humidity', 'precipitation'],
        config: { deviceId: '70:ee:50:00:00:01', outdoorId: '02:00:00:00:00:01', rainId: '05:00:00:00:00:01' },
      },
    ]);
  });

  it('reads an empty getmeasure answer, whether an object or a list', () => {
    expect(measuresSchema.parse([])).toEqual({});
    expect(measuresSchema.parse({})).toEqual({});
    expect(measuresSchema.safeParse({ '1765274400': ['3.5'] }).success).toBe(false);
  });

  it('reads getmeasure series, value by value in the order of the types', () => {
    expect(parseMeasures({ '1765274400': [3.5, 91], '1765272600': [3.1, null] }, ['temperature', 'humidity'])).toEqual([
      { time: new Date(1765272600 * 1000), temperature: 3.1, humidity: null },
      { time: new Date(1765274400 * 1000), temperature: 3.5, humidity: 91 },
    ]);
  });

  it('asks each module for its measures and puts them together, page after page', async () => {
    await connect();
    const start = Date.parse('2026-12-01T00:15:00Z') / 1000;
    answerFetch(url => {
      const begin = Number(url.searchParams.get('date_begin'));
      const types = url.searchParams.get('type')!;
      // The outdoor module answers 1024 points, then the rest; the rain gauge, two points.
      const count = types === 'sum_rain' ? 2 : begin === start ? 1024 : 3;
      const first = types === 'sum_rain' ? start : begin;
      const points = Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          String(first + index * 1800),
          types === 'sum_rain' ? [0.2] : [index, 80],
        ]),
      );
      return Response.json({ body: points });
    });

    const readings = await netatmoSource.fetchReadings(
      { deviceId: 'main', outdoorId: 'outdoor', rainId: 'rain' },
      new Date(start * 1000),
      new Date((start + 1100 * 1800) * 1000),
    );
    const measures = calls.filter(call => call.url.pathname === '/api/getmeasure');
    expect(measures.map(call => call.url.searchParams.get('type'))).toEqual([
      'temperature,humidity',
      'temperature,humidity',
      'sum_rain',
    ]);
    expect(measures[0]!.url.searchParams.get('module_id')).toBe('outdoor');
    expect(measures[0]!.url.searchParams.get('scale')).toBe('30min');
    expect(readings).toHaveLength(1027);
    expect(readings[0]).toEqual({ time: new Date(start * 1000), temperature: 0, humidity: 80, precipitation: 0.2 });
  });
});

describe('station and Open-Meteo together', () => {
  const at = (time: string) => new Date(`2026-12-09T${time}:00Z`);

  const station = (siteId: number) =>
    useDrizzle()
      .insert(weatherStationTable)
      .values({
        siteId,
        provider: 'netatmo',
        externalId: 'main',
        name: 'Jardin',
        config: { deviceId: 'main', outdoorId: 'outdoor', rainId: 'rain' },
        createdAt: new Date(),
      })
      .returning()
      .get();

  const openMeteo = (siteId: number, time: string, values: Partial<typeof weatherTable.$inferInsert>) =>
    useDrizzle()
      .insert(weatherTable)
      .values({
        siteId,
        time: at(time),
        temperature: 5,
        humidity: 70,
        precipitation: 0,
        snowfall: 0,
        windSpeed: 12,
        cloudCover: 90,
        weatherCode: 3,
        ...values,
      })
      .run();

  it('takes the station’s value for each field it has, Open-Meteo’s for the others', () => {
    const base = {
      time: at('09:00'),
      temperature: 5,
      humidity: 70,
      precipitation: 0,
      snowfall: 0,
      windSpeed: 12,
      cloudCover: 90,
      weatherCode: 3,
    };
    const merged = mergeWeather(
      base,
      { provider: 'netatmo', fields: ['temperature', 'humidity'], values: { temperature: 3.2, humidity: null } },
      1,
      base.time,
    );
    // No humidity measured (module offline): Open-Meteo's stays.
    expect(merged).toMatchObject({
      temperature: 3.2,
      humidity: 70,
      windSpeed: 12,
      sources: { temperature: 'netatmo' },
    });
    expect(mergeWeather(null, null, 1, base.time)).toBeNull();
  });

  it('gives a visit the reading whose period contains its start', async () => {
    const site = newSite();
    const { id } = station(site.id);
    openMeteo(site.id, '09:15', {});
    answerFetch(() => Response.json({}));
    // Readings at 9:15 and 9:45, each over 30 minutes.
    const { weatherStationReadingTable } = await import('../../server/database/schema');
    useDrizzle()
      .insert(weatherStationReadingTable)
      .values([
        { stationId: id, time: at('09:15'), temperature: 2.4, humidity: 93, precipitation: 0.6 },
        { stationId: id, time: at('09:45'), temperature: 2.8, humidity: 90, precipitation: 0 },
      ])
      .run();

    const weather = weatherAt(site.id, at('09:20'))!;
    expect(weather).toMatchObject({
      temperature: 2.4,
      humidity: 93,
      // 0.6 mm over 30 minutes, brought to Open-Meteo's quarter hour.
      precipitation: 0.3,
      weatherCode: 3,
      cloudCover: 90,
      windSpeed: 12,
      sources: { temperature: 'netatmo', humidity: 'netatmo', precipitation: 'netatmo' },
    });
    // Too far from any reading: Open-Meteo alone.
    expect(weatherAt(site.id, at('10:31'))).toBeNull();
    openMeteo(site.id, '11:00', {});
    expect(weatherAt(site.id, at('11:05'))).toMatchObject({ temperature: 5, sources: {} });

    // An hour for the stats: means, and the rain of the hour.
    const [hour] = weatherBetween(at('09:00'), at('10:00'), site.id);
    expect(hour).toMatchObject({ humidity: 91.5, precipitation: 0.6, weatherCode: 3 });
    expect(hour!.temperature).toBeCloseTo(2.6);
  });

  it('fetches a new station back to the site’s oldest visit, then from its last reading', async () => {
    const site = newSite();
    await connect();
    const now = new Date('2026-12-09T12:00:00Z');
    answerFetch(url =>
      url.pathname === '/api/getstationsdata'
        ? Response.json({
            body: {
              devices: [
                {
                  _id: 'main',
                  type: 'NAMain',
                  station_name: 'Jardin',
                  modules: [{ _id: 'outdoor', type: 'NAModule1' }],
                },
              ],
            },
          })
        : Response.json({ body: { [String(Date.parse('2026-12-09T11:15:00Z') / 1000)]: [4, 88] } }),
    );
    const linked = await linkStation(site.id, { provider: 'netatmo', id: 'main' });
    await vi.waitFor(() =>
      expect(useDrizzle().select().from(weatherStationTable).get()?.lastReadingAt).toEqual(at('11:15')),
    );

    calls.length = 0;
    await refreshStation({ ...linked!, lastReadingAt: at('11:15') }, now);
    expect(calls[0]!.url.searchParams.get('date_begin')).toBe(String(Date.parse('2026-12-09T10:15:00Z') / 1000));
    expect(siteStations(translator('en')).get(site.id)).toMatchObject({ name: 'Jardin', lastError: null });
    // The outdoor module, never the indoor base, is asked for readings.
    expect(calls[0]!.url.searchParams.get('module_id')).toBe('outdoor');

    // A failure is kept on the station, and Open-Meteo is left alone.
    answerFetch(() => Response.json({ error: { code: 26, message: 'User usage reached' } }, { status: 403 }));
    await expect(refreshStation(linked!, now)).rejects.toBeTruthy();
    expect(siteStations(translator('en')).get(site.id)?.lastError).toContain('User usage reached');

    await linkStation(site.id, null);
    expect(siteStations(translator('en')).size).toBe(0);
  });
});

describe('what the settings show of the stations', () => {
  it('gives the latest reading of each site, and only for the service asked', () => {
    const site = newSite();
    const station = useDrizzle()
      .insert(weatherStationTable)
      .values({
        siteId: site.id,
        provider: 'netatmo',
        externalId: 'a',
        config: {},
        name: 'Terrasse',
        createdAt: new Date(),
      })
      .returning()
      .get();
    expect(stationSummaries('netatmo', translator('en'))).toMatchObject([{ siteId: site.id, reading: null }]);

    const readings = [
      { time: new Date(10 * MINUTE), temperature: 3 },
      { time: new Date(40 * MINUTE), temperature: 0, humidity: 81 },
    ];
    for (const reading of readings)
      useDrizzle()
        .insert(weatherStationReadingTable)
        .values({ stationId: station.id, ...reading })
        .run();
    expect(stationSummaries('netatmo', translator('en'))).toEqual([
      {
        siteId: site.id,
        siteName: 'Mangeoire',
        name: 'Terrasse',
        lastError: null,
        reading: {
          at: new Date(40 * MINUTE).toISOString(),
          temperature: 0,
          humidity: 81,
          precipitation: null,
          windSpeed: null,
        },
      },
    ]);
    expect(stationSummaries('other', translator('en'))).toEqual([]);
  });
});
