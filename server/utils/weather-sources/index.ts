import { netatmoSource } from './netatmo';
import type { WeatherSource } from './types';

export type { StationOffer, StationReading, WeatherSource } from './types';

/** Station brands Oizo can read. Adding one (MQTT, Home Assistant…): a file in this folder, declared here. */
export const WEATHER_SOURCES: Record<string, WeatherSource> = {
  [netatmoSource.provider]: netatmoSource,
};

export const weatherSource = (provider: string) => WEATHER_SOURCES[provider];
