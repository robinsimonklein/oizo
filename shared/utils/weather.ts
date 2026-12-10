import { formatNumber, formatTemperature } from './format';
import type { Locale } from './locale';

// Presentation of the weather, on the browser side as well as the server side. Open-Meteo gives every field; a local
// station linked to the site replaces the fields it measures.

/** Fields a local weather station can provide instead of Open-Meteo. */
export const STATION_FIELDS = ['temperature', 'humidity', 'precipitation', 'windSpeed'] as const;
export type StationField = (typeof STATION_FIELDS)[number];

/** Where a value comes from: `open-meteo`, or the provider of the site's station (`netatmo`…). */
export type WeatherSourceName = string;
export const OPEN_METEO = 'open-meteo';

/** Display name of a weather source. */
export const weatherSourceLabel = (source: WeatherSourceName) =>
  ({ 'open-meteo': 'Open-Meteo', netatmo: 'Netatmo' })[source] ?? source;

export type Weather = {
  time: string;
  temperature: number | null;
  /** % relative humidity. */
  humidity: number | null;
  precipitation: number | null;
  snowfall: number | null;
  windSpeed: number | null;
  cloudCover: number | null;
  weatherCode: number | null;
  /** Source of the fields a station can provide, when it is not Open-Meteo. */
  sources: Partial<Record<StationField, WeatherSourceName>>;
};

/** The sky, whose label is `weather.sky.<kind>`. */
export type SkyKind = 'clear' | 'partly' | 'overcast' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunderstorm';
type Sky = { kind: SkyKind; icon: string };

// WMO 4677 codes as Open-Meteo gives them (https://open-meteo.com/en/docs, "WMO Weather interpretation codes").
const SKIES: [number[], Sky][] = [
  [[0], { kind: 'clear', icon: 'i-lucide-sun' }],
  [[1, 2], { kind: 'partly', icon: 'i-lucide-cloud-sun' }],
  [[3], { kind: 'overcast', icon: 'i-lucide-cloud' }],
  [[45, 48], { kind: 'fog', icon: 'i-lucide-cloud-fog' }],
  [[51, 53, 55, 56, 57], { kind: 'drizzle', icon: 'i-lucide-cloud-drizzle' }],
  [[61, 63, 65, 66, 67, 80, 81, 82], { kind: 'rain', icon: 'i-lucide-cloud-rain' }],
  [[71, 73, 75, 77, 85, 86], { kind: 'snow', icon: 'i-lucide-cloud-snow' }],
  [[95, 96, 99], { kind: 'thunderstorm', icon: 'i-lucide-cloud-lightning' }],
];

export const skyOf = (code: number | null): Sky | null =>
  code === null ? null : (SKIES.find(([codes]) => codes.includes(code))?.[1] ?? null);

/** What falls during the hour: snow wins over rain. The label of each is `weather.precipitation.<kind>`. */
export type Precipitation = 'dry' | 'rain' | 'snow';
export const precipitationOf = ({ precipitation, snowfall }: Pick<Weather, 'precipitation' | 'snowfall'>) =>
  (snowfall ?? 0) > 0 ? 'snow' : (precipitation ?? 0) >= 0.1 ? 'rain' : ('dry' as Precipitation);

/** Temperature bands, of 5 °C. */
export const TEMPERATURE_BANDS = [
  { min: -Infinity, max: 0 },
  { min: 0, max: 5 },
  { min: 5, max: 10 },
  { min: 10, max: 15 },
  { min: 15, max: 20 },
  { min: 20, max: Infinity },
];
export const temperatureBand = (temperature: number) => TEMPERATURE_BANDS.findIndex(({ max }) => temperature < max);

/** "< 0 °C", "0–5 °C", "≥ 20 °C". */
export const temperatureBandLabel = (locale: Locale, index: number) => {
  const { min, max } = TEMPERATURE_BANDS[index]!;
  if (min === -Infinity) return `< ${formatTemperature(locale, max)}`;
  if (max === Infinity) return `≥ ${formatTemperature(locale, min)}`;
  return `${formatNumber(locale, min)}–${formatTemperature(locale, max)}`;
};
