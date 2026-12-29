// Services connected in the settings (Integrations tab).

import type { Geoprivacy, InaturalistProject } from './inaturalist';
import type { StationField } from './weather';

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

/** The station of a site, and what it said last. */
export type StationSummary = {
  siteId: number;
  siteName: string;
  name: string;
  /** Last failure, in the language of the request. */
  lastError: string | null;
  /** Empty until its first reading. A field it does not measure is null. */
  reading: ({ at: string } & Record<StationField, number | null>) | null;
};

/** An observation sent to iNaturalist. */
export type SentObservation = {
  observationId: number;
  url: string;
  /** The species' name, in the language of the request. */
  name: string;
  /** The bird whose photo was sent, unless its visit is gone. */
  detectionId: string | null;
  sentAt: string;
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
  /** The latest reading of each site's station, by site name. */
  stations: StationSummary[];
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
  /** The projects an observation is added to by default. */
  projects: InaturalistProject[];
  /** Last failure, in the language of the request. */
  lastError: string | null;
  /** To paste into the iNaturalist application's settings: where iNaturalist sends the person back. */
  redirectUri: string;
  /** What was sent from here: how many observations, and the latest ones. */
  observations: { total: number; latest: SentObservation[] };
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

/** What is wrong with a service: its connection, or a station it no longer reads. */
export const integrationProblem = (integrations: Integrations, provider: IntegrationProvider) =>
  integrations[provider].lastError ??
  (provider === 'netatmo' && integrations.netatmo.connected
    ? (integrations.netatmo.stations.find(station => station.lastError)?.lastError ?? null)
    : null);
