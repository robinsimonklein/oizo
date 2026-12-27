import { z } from 'zod';
import type { SiteWeatherStation } from './integrations';
import type { Translate } from './locale';

/** Types of site; the label of each is `sites.types.<type>`. */
export const SITE_TYPES = ['feeder', 'nestbox'] as const;

export type SiteType = (typeof SITE_TYPES)[number];

export const siteSchema = (t: Translate) =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, t('validation.required'))
      .max(60, t('validation.maxLength', { count: 60 })),
    type: z.enum(SITE_TYPES),
    // Optional site position: it is used to know the species of the region.
    latitude: z.number().min(-90).max(90).nullable().default(null),
    longitude: z.number().min(-180).max(180).nullable().default(null),
    // Turn Frigate's detection off at night. Left out, it does not change.
    nightPause: z.boolean().optional(),
  });

export type SiteFields = z.infer<ReturnType<typeof siteSchema>>;

export type GeoPoint = { latitude: number; longitude: number };

/** A placed site shown on the map of another one, to place it in the same garden. */
export type PlacedSite = GeoPoint & { name: string };

/** The sites that have a position, for the map of another one. */
export const placedSites = (sites: Pick<SiteFields, 'name' | 'latitude' | 'longitude'>[]): PlacedSite[] =>
  sites.flatMap(({ name, latitude, longitude }) =>
    latitude === null || longitude === null ? [] : [{ name, latitude, longitude }],
  );

/** West, south, east and north edges, in degrees. */
export type Bounds = [number, number, number, number];

/** A place found by name or address, to move the map there. */
export type Place = GeoPoint & {
  label: string;
  /** City, region and country, without what the label already says. */
  detail: string;
  /** The extent of a town or a region; none for an address. */
  bounds: Bounds | null;
};

/**
 * Coordinates kept with 5 decimals, about 1 m: less than a pixel at the map's closest zoom, so the pin stays where it
 * was dropped once saved.
 */
export const roundCoordinate = (value: number) => Math.round(value * 100_000) / 100_000;

/**
 * Coordinates sent to Open-Meteo and GBIF, with 3 decimals (about 100 m): enough for the weather and the species of
 * the region, without telling them where the feeder stands exactly.
 */
export const areaCoordinate = (value: number) => Math.round(value * 1000) / 1000;

/** The position typed in a form (text), if both coordinates are numbers within bounds. */
export const parsePosition = (latitude: string, longitude: string): GeoPoint | null => {
  const parse = (value: string, limit: number) => {
    const number = value.trim() ? Number(value) : NaN;
    return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
  };
  const [lat, lon] = [parse(latitude, 90), parse(longitude, 180)];
  return lat === null || lon === null ? null : { latitude: lat, longitude: lon };
};

/** Detection paused for the night, or asked to be and still on: Frigate did not follow. */
export type NightPauseState = 'paused' | 'refused';

export type Site = SiteFields & {
  id: number;
  nightPause: boolean;
  /** `clearDays`: days its clear view was learned from (`shared/utils/camera-view.ts`). */
  cameras: { id: number; frigateName: string; clearDays: number; nightPause: NightPauseState | null }[];
  visits: number;
  /** Local species list obtained from GBIF, otherwise every species of the model. */
  speciesFetchedAt: string | null;
  /** Species the model can suggest on this site. */
  allowedSpecies: number;
  /** Local weather station whose values replace Open-Meteo's for the fields it measures. */
  weatherStation: SiteWeatherStation | null;
};

export type SiteSpecies = {
  id: number;
  /** In the language of the request. */
  name: string;
  scientificName: string | null;
  /** Observations around the site, according to GBIF. */
  occurrences: number;
  /** Kept based on GBIF (or the full list), without a manual choice. */
  expected: boolean;
  choice: 'include' | 'exclude' | null;
  allowed: boolean;
};
