import { formatNumber, formatTemperature } from './format';
import type { Locale } from './locale';

// Presentation of Open-Meteo weather, on the browser side as well as the server side.

export type Weather = {
  time: string;
  temperature: number | null;
  precipitation: number | null;
  snowfall: number | null;
  windSpeed: number | null;
  cloudCover: number | null;
  weatherCode: number | null;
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
