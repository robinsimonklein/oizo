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
  });

export type SiteFields = z.infer<ReturnType<typeof siteSchema>>;

export type Site = SiteFields & {
  id: number;
  cameras: { id: number; frigateName: string }[];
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
