import type { SpeciesSound } from './sound';

/** A species that has already visited: one cell of the notebook. */
export type SeenSpecies = {
  id: number;
  /** In the language of the request. */
  name: string;
  scientificName: string | null;
  visits: number;
  /** ISO dates. */
  firstSeen: string;
  lastSeen: string;
  /** False as long as no visit is identified with enough certainty. */
  sure: boolean;
  /** Detection whose image represents the species. */
  coverId: string | null;
  /** How common it is over the year in the sector of the sites where it came; empty while GBIF has not said. */
  rarity: SpeciesRarity | null;
};

export type RarityLevel = 'common' | 'uncommon' | 'rare';

/** A species' share of the bird observations in a site's sector (within 25 km, according to GBIF), and its level. */
export type SpeciesRarity = { level: RarityLevel; share: number };

/** The same at a visit's date: `outOfSeason` if the species is common there over the year, just not then. */
export type VisitRarity = SpeciesRarity & { outOfSeason: boolean };

/** A month of a species' presence in the sector; empty if GBIF has too few observations that month. */
export type MonthPresence = SpeciesRarity | null;

export type SpeciesDetail = SeenSpecies & {
  history: { startedAt: string; endedAt: string | null }[];
  gallery: { detectionId: string; visitId: number }[];
  /** Image pinned by hand, if there is one. */
  pinnedId: string | null;
  /**
   * Its presence in the sector month by month (January first), around the site its rarity comes from; `site` names it
   * when the species came to several placed sites.
   */
  presence: { site: string | null; months: MonthPresence[] } | null;
  /** Its reference recordings (song, call…); empty without any. */
  sounds: SpeciesSound[];
  /** Whether there is a map of where it lives (`SpeciesRange`). */
  hasRange: boolean;
};

/** What Wikidata and Wikipedia say about the species. */
export type SpeciesInfo = {
  wikidataId: string | null;
  iucnStatus: string | null;
  lengthCm: number | null;
  wingspanCm: number | null;
  wikipediaUrl: string | null;
  extract: string | null;
  imageUrl: string | null;
};

/** A species' reference photo, from Wikimedia Commons: what its license asks to show. */
export type SpeciesPhoto = {
  author: string | null;
  license: string | null;
  licenseUrl: string | null;
  /** The file's page on Commons. */
  source: string;
};

/** AVONET traits (Tobias et al. 2022): mass in grams, folded wing length in millimeters. */
export type SpeciesTraits = {
  mass: number | null;
  wing: number | null;
  trophicNiche: string | null;
  /** 1 resident, 2 partially migratory, 3 migratory. */
  migration: number | null;
  habitat: string | null;
};

/** The species' behavior at home, from its visits. */
export type SpeciesHabits = {
  /** Median arrival relative to sunrise, in minutes; null without a placed site. */
  afterSunrise: number | null;
  /** Birds at the same time: on average and at most. */
  averageBirds: number;
  maxBirds: number;
  /** First and last visit of the current season (ISO dates), null if none. */
  seasonFirst: string | null;
  seasonLast: string | null;
  /** Temperature on arrival, over visits whose weather is known. */
  temperature: { min: number; max: number; average: number } | null;
  /** Share of visits (with weather) made in rain or snow. */
  wetShare: number | null;
};

/** Red List categories: the label of each is `species.iucn.<code>`. */
/** Badge colors of the levels shown: a common species gets no badge. */
export const RARITY_COLORS: Record<RarityLevel, 'neutral' | 'warning' | 'error'> = {
  common: 'neutral',
  uncommon: 'warning',
  rare: 'error',
};

export const IUCN_COLORS: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = {
  LC: 'success',
  NT: 'warning',
  VU: 'warning',
  EN: 'error',
  CR: 'error',
  EW: 'error',
  EX: 'error',
  DD: 'neutral',
};

/** The label of each is `species.migration.<value>`. */
export const MIGRATIONS: Record<number, string> = { 1: 'resident', 2: 'partial', 3: 'migratory' };

/** AVONET habitats, and the id of their label (`species.habitat.<id>`). */
export const HABITATS: Record<string, string> = {
  Forest: 'forest',
  Woodland: 'woodland',
  Shrubland: 'shrubland',
  Grassland: 'grassland',
  'Human Modified': 'humanModified',
  Wetland: 'wetland',
  Riverine: 'riverine',
  Coastal: 'coastal',
  Marine: 'marine',
  Desert: 'desert',
  Rock: 'rock',
};

/**
 * Diet (AVONET trophic niche), and the id of its label and of the general feeding advice that follows from it
 * (`species.diet.<id>.label` and `.feeding`). This advice is what is given for any bird of that diet, not specific to
 * the species.
 */
export const DIETS: Record<string, string> = {
  Granivore: 'granivore',
  Invertivore: 'invertivore',
  Omnivore: 'omnivore',
  Frugivore: 'frugivore',
  Nectarivore: 'nectarivore',
  'Herbivore terrestrial': 'terrestrialHerbivore',
  'Herbivore aquatic': 'aquaticHerbivore',
  'Aquatic predator': 'aquaticPredator',
  Vertivore: 'vertivore',
  Scavenger: 'scavenger',
};

export type SpeciesExtras = {
  info: SpeciesInfo | null;
  traits: SpeciesTraits | null;
  habits: SpeciesHabits;
  photo: SpeciesPhoto | null;
};

/** Where a species lives, drawn on the world map (`app/assets/world-land.json`). */
export type SpeciesRange = {
  /** An SVG path, to be filled `evenodd`. */
  path: string;
  /** The part of the world to show, as an SVG `viewBox`: left, top, width, height. */
  view: [number, number, number, number];
  /**
   * Where it is in each season, of the northern hemisphere: paths wider than the range, which clips them. Empty when not
   * known, or for a species that does not migrate.
   */
  seasons: { season: 'year' | 'summer' | 'winter' | 'passage' | 'unknown'; path: string }[];
  /** Whether it lives at sea too: otherwise only the land is colored. */
  atSea: boolean;
  /** Its page at iNaturalist. */
  source: string;
};
