import { z } from 'zod';
import type { StationField } from '../../../shared/utils/weather';
import { NETATMO, netatmoGet } from '../integrations/netatmo';
import { readIntegration } from '../integrations/store';
import type { StationOffer, StationReading, WeatherSource } from './types';

// Netatmo weather stations (https://dev.netatmo.com/apidocumentation/weather): a main indoor module (NAMain) and
// optional outdoor (NAModule1: temperature, humidity), anemometer (NAModule2) and rain gauge (NAModule3) modules.
// Readings come from `getmeasure` at its finest scale, 30 minutes: the same call for the latest values and to catch up.

const SCALE = '30min';
const PERIOD = 30 * 60 * 1000;
// Most points `getmeasure` returns per call.
const LIMIT = 1024;

const configSchema = z.object({
  deviceId: z.string(),
  outdoorId: z.string().optional(),
  windId: z.string().optional(),
  rainId: z.string().optional(),
});
type NetatmoStation = z.infer<typeof configSchema>;

// Per module: the `getmeasure` types asked, and the field each value goes to, in the same order.
const MEASURES: { module: keyof NetatmoStation; types: string[]; fields: StationField[] }[] = [
  { module: 'outdoorId', types: ['temperature', 'humidity'], fields: ['temperature', 'humidity'] },
  { module: 'rainId', types: ['sum_rain'], fields: ['precipitation'] },
  { module: 'windId', types: ['windstrength'], fields: ['windSpeed'] },
];

const moduleSchema = z.object({ _id: z.string(), type: z.string(), module_name: z.string().optional() });
export const stationsDataSchema = z.object({
  devices: z
    .array(
      moduleSchema.extend({
        station_name: z.string().optional(),
        home_name: z.string().optional(),
        modules: z.array(moduleSchema).optional(),
      }),
    )
    .optional(),
});
/** `getmeasure` with `optimize=false`: `{ "<unix time>": [values in the order of the types] }`. */
// Without any point in the period, Netatmo may answer an empty list instead.
export const measuresSchema = z.preprocess(
  body => (Array.isArray(body) && !body.length ? {} : body),
  z.record(z.string(), z.array(z.number().nullable())),
);

/**
 * Stations of `getstationsdata` that have at least one outdoor module. Netatmo names the station after its indoor base
 * ("Salon (Intérieur)"), while readings come from the outdoor modules: the choice is named after those ("Salon ·
 * Extérieur, Pluviomètre"). A module that is unreachable for now is kept: it will report again.
 */
export const parseStations = (body: z.infer<typeof stationsDataSchema>): StationOffer[] =>
  (body.devices ?? [])
    .filter(device => device.type === 'NAMain')
    .flatMap(device => {
      const find = (type: string) => device.modules?.find(module => module.type === type);
      const outdoor = { outdoorId: find('NAModule1'), windId: find('NAModule2'), rainId: find('NAModule3') };
      const config: NetatmoStation = {
        deviceId: device._id,
        ...Object.fromEntries(Object.entries(outdoor).flatMap(([key, module]) => (module ? [[key, module._id]] : []))),
      };
      const fields = fieldsOf(config);
      if (!fields.length) return [];
      const home = device.home_name || device.station_name || device._id;
      const modules = Object.values(outdoor).flatMap(module => (module?.module_name ? [module.module_name] : []));
      const name = modules.length ? `${home} · ${modules.join(', ')}` : home;
      return [{ provider: NETATMO, id: device._id, name, fields, config }];
    });

const fieldsOf = (config: Record<string, unknown>): StationField[] => {
  const station = configSchema.safeParse(config);
  if (!station.success) return [];
  return MEASURES.flatMap(({ module, fields }) => (station.data[module] ? fields : []));
};

/** Readings of a `getmeasure` answer, oldest first. */
export const parseMeasures = (body: z.infer<typeof measuresSchema>, fields: StationField[]): StationReading[] =>
  Object.entries(body)
    .map(([time, values]) => ({
      time: new Date(Number(time) * 1000),
      ...Object.fromEntries(fields.map((field, index) => [field, values?.[index] ?? null])),
    }))
    .filter(reading => !Number.isNaN(reading.time.getTime()))
    .sort((a, b) => a.time.getTime() - b.time.getTime());

const fetchModule = async (
  deviceId: string,
  moduleId: string,
  { types, fields }: (typeof MEASURES)[number],
  from: Date,
  to: Date,
) => {
  const readings: StationReading[] = [];
  let begin = Math.floor(from.getTime() / 1000);
  const end = Math.floor(to.getTime() / 1000);
  // Page after page: a call stops at 1024 points (about 21 days at 30 minutes).
  while (begin < end) {
    const page = parseMeasures(
      await netatmoGet('getmeasure', measuresSchema, {
        device_id: deviceId,
        // The main module's own measures are asked without `module_id`.
        ...(moduleId !== deviceId && { module_id: moduleId }),
        scale: SCALE,
        type: types.join(','),
        date_begin: String(begin),
        date_end: String(end),
        limit: String(LIMIT),
        optimize: 'false',
      }),
      fields,
    );
    readings.push(...page);
    if (page.length < LIMIT) break;
    begin = Math.floor(page.at(-1)!.time.getTime() / 1000) + 1;
  }
  return readings;
};

export const netatmoSource: WeatherSource = {
  provider: NETATMO,
  period: PERIOD,
  isConnected: () => !!readIntegration<{ refreshToken: string }>(NETATMO).config.refreshToken,
  listStations: async () => parseStations(await netatmoGet('getstationsdata', stationsDataSchema)),
  fieldsOf,
  fetchReadings: async (config, from, to) => {
    const station = configSchema.parse(config);
    // One series per module, put together by time.
    const byTime = new Map<number, StationReading>();
    for (const measure of MEASURES) {
      const moduleId = station[measure.module];
      if (!moduleId) continue;
      for (const reading of await fetchModule(station.deviceId, moduleId, measure, from, to)) {
        const time = reading.time.getTime();
        byTime.set(time, { ...byTime.get(time), ...reading });
      }
    }
    return [...byTime.values()].sort((a, b) => a.time.getTime() - b.time.getTime());
  },
};
