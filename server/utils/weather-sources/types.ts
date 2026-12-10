import type { WeatherStationChoice } from '../../../shared/utils/integrations';
import type { StationField } from '../../../shared/utils/weather';

/**
 * What a station measured over the period centered on `time` (see `WeatherSource.period`): means for temperature,
 * humidity and wind, total for precipitation. A field a station does not measure stays absent.
 */
export type StationReading = { time: Date } & Partial<Record<StationField, number | null>>;

/** A station offered for a site, with what its source needs to read it. */
export type StationOffer = WeatherStationChoice & { config: Record<string, unknown> };

/**
 * A brand of weather station (Netatmo, later generic MQTT, Home Assistant, Ecowitt…). Each one is a file of this
 * folder, declared in `index.ts`: its connection lives in the Integrations settings, the choice of a station in the
 * site's settings.
 */
export type WeatherSource = {
  /** Stored in `weather_station.provider`. */
  provider: string;
  /** Milliseconds covered by one reading. */
  period: number;
  /** The service is connected: stations can be listed and read. */
  isConnected: () => boolean;
  /** The stations the connected account can read. */
  listStations: () => Promise<StationOffer[]>;
  /** The fields a station, as stored, measures. */
  fieldsOf: (_config: Record<string, unknown>) => StationField[];
  /** The readings of a station between two times, oldest first. */
  fetchReadings: (_config: Record<string, unknown>, _from: Date, _to: Date) => Promise<StationReading[]>;
};
