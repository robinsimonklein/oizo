// Services connected in the settings (Integrations tab).

import type { Geoprivacy } from './inaturalist';

export const INTEGRATION_PROVIDERS = ['netatmo', 'inaturalist'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];
export const INTEGRATION_NAMES: Record<IntegrationProvider, string> = {
  netatmo: 'Netatmo',
  inaturalist: 'iNaturalist',
};

/** Their square logos, in `public/`. */
export const INTEGRATION_LOGOS: Record<IntegrationProvider, string> = {
  netatmo: '/integrations/netatmo.svg',
  inaturalist: '/integrations/inaturalist.png',
};

/** The Netatmo connection, as the settings see it: never the secret nor the tokens. */
export type NetatmoStatus = {
  clientId: string;
  clientSecretSet: boolean;
  /** A refresh token is held. */
  connected: boolean;
  connectedAt: string | null;
  /** Last failure, in the language of the request. */
  lastError: string | null;
  /** To paste into the Netatmo app's settings: where Netatmo sends the person back. */
  redirectUri: string;
};

/** The iNaturalist connection, as the settings see it: never the secret nor the tokens. */
export type InaturalistStatus = {
  clientId: string;
  clientSecretSet: boolean;
  connected: boolean;
  connectedAt: string | null;
  /** The iNaturalist account observations are sent as. */
  login: string | null;
  geoprivacy: Geoprivacy;
  /** Last failure, in the language of the request. */
  lastError: string | null;
  /** To paste into the iNaturalist application's settings: where iNaturalist sends the person back. */
  redirectUri: string;
};

export type Integrations = {
  netatmo: NetatmoStatus;
  inaturalist: InaturalistStatus;
};

/** A station a connected service offers for a site. */
export type WeatherStationChoice = {
  provider: string;
  /** Identifies the station within its provider. */
  id: string;
  name: string;
  /** Fields this station measures, see `STATION_FIELDS`. */
  fields: string[];
};

/** The station linked to a site, as the settings show it. */
export type SiteWeatherStation = {
  provider: string;
  id: string;
  name: string;
  fields: string[];
  lastReadingAt: string | null;
  lastSuccessAt: string | null;
  /** Last failure, in the language of the request. */
  lastError: string | null;
};
