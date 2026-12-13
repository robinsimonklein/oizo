import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { compareNames } from '../../shared/utils/format';
import { DEFAULT_LOCALE, type Locale, type Translate } from '../../shared/utils/locale';
import type { SiteSpecies } from '../../shared/utils/site';
import gbif from '../database/gbif.json';
import { siteSpeciesTable, siteTable, speciesTable } from '../database/schema';
import species from '../database/species.json';
import { useDrizzle } from './drizzle';
import { ALL_CLASSES } from './prediction';
import { speciesName } from './species';
import { translator } from './i18n';

// The species that can be seen on a site come from GBIF (https://www.gbif.org): those observed since 2015 within
// 25 km, at least 20 times to rule out typos and strays. The model then only chooses
// among them. Without coordinates, or until GBIF has answered, no region is assumed: every species of the model is allowed. Choices
// made by hand always take precedence.

export const RADIUS_KM = 25;
export const MIN_OCCURRENCES = 20;
const SINCE_YEAR = 2015;

const gbifKeys = gbif as Record<string, number>;
const classIndex = new Map(species.map(({ en }, index) => [en, index]));
const UNKNOWN = classIndex.get('Unknown')!;

const occurrencesSchema = z.object({
  facets: z.array(z.object({ counts: z.array(z.object({ name: z.string(), count: z.number() })) })),
});

/** Number of observations of each bird species (GBIF key) around a point. */
export const fetchOccurrences = async (latitude: number, longitude: number) => {
  const url = new URL('https://api.gbif.org/v1/occurrence/search');
  url.searchParams.set('geoDistance', `${latitude},${longitude},${RADIUS_KM}km`);
  // Class of birds in GBIF's taxonomy.
  url.searchParams.set('classKey', '212');
  url.searchParams.set('year', `${SINCE_YEAR},${new Date().getFullYear()}`);
  url.searchParams.set('limit', '0');
  url.searchParams.set('facet', 'speciesKey');
  url.searchParams.set('facetLimit', '2000');
  url.searchParams.set('facetMincount', '1');

  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`GBIF answered ${response.status}`);
  const { facets } = occurrencesSchema.parse(await response.json());

  return new Map((facets[0]?.counts ?? []).map(({ name, count }) => [Number(name), count]));
};

let cache = new Map<number, number[]>();

/**
 * Fetches from GBIF the species observed around the site. Without coordinates, every species of the model is allowed. Choices
 * made by hand are kept.
 */
export const refreshSiteSpecies = async (siteId: number) => {
  const db = useDrizzle();
  const site = db.select().from(siteTable).where(eq(siteTable.id, siteId)).get();
  if (!site) return;

  const occurrences =
    site.latitude === null || site.longitude === null
      ? undefined
      : await fetchOccurrences(site.latitude, site.longitude);

  db.transaction(tx => {
    tx.update(siteSpeciesTable).set({ occurrences: 0 }).where(eq(siteSpeciesTable.siteId, siteId)).run();
    if (occurrences) {
      for (const row of tx.select().from(speciesTable).all()) {
        const count = occurrences.get(gbifKeys[row.englishName] ?? 0) ?? 0;
        if (!count) continue;
        tx.insert(siteSpeciesTable)
          .values({ siteId, speciesId: row.id, occurrences: count })
          .onConflictDoUpdate({
            target: [siteSpeciesTable.siteId, siteSpeciesTable.speciesId],
            set: { occurrences: count },
          })
          .run();
      }
    }
    // Without observation or choice, a row says nothing.
    tx.delete(siteSpeciesTable)
      .where(
        and(eq(siteSpeciesTable.siteId, siteId), eq(siteSpeciesTable.occurrences, 0), isNull(siteSpeciesTable.choice)),
      )
      .run();
    tx.update(siteTable)
      .set({ speciesFetchedAt: occurrences ? new Date() : null })
      .where(eq(siteTable.id, siteId))
      .run();
  });
  cache = new Map();
};

/** The reference species, and which ones the model can suggest on this site. */
export const listSiteSpecies = (siteId: number, locale: Locale = DEFAULT_LOCALE): SiteSpecies[] => {
  const db = useDrizzle();
  const site = db.select().from(siteTable).where(eq(siteTable.id, siteId)).get();
  if (!site) return [];

  const rows = new Map(
    db
      .select()
      .from(siteSpeciesTable)
      .where(eq(siteSpeciesTable.siteId, siteId))
      .all()
      .map(row => [row.speciesId, row]),
  );
  const local = site.speciesFetchedAt !== null;
  const compare = compareNames(locale);

  return db
    .select()
    .from(speciesTable)
    .all()
    .map(({ id, englishName, scientificName, ...names }) => {
      const row = rows.get(id);
      const occurrences = row?.occurrences ?? 0;
      const expected = local ? occurrences >= MIN_OCCURRENCES : true;
      return {
        id,
        name: speciesName({ englishName, ...names }, locale),
        scientificName,
        occurrences,
        expected,
        choice: row?.choice ?? null,
        allowed: row?.choice ? row.choice === 'include' : expected,
      };
    })
    .sort((a, b) => Number(b.allowed) - Number(a.allowed) || compare(a.name, b.name));
};

/** Adds or removes a species on a site. Going back to GBIF's choice (or the full list) erases the choice. */
export const setSiteSpecies = (siteId: number, speciesId: number, allowed: boolean) => {
  const current = listSiteSpecies(siteId).find(item => item.id === speciesId);
  if (!current) return false;

  const choice = allowed === current.expected ? null : allowed ? 'include' : 'exclude';
  useDrizzle()
    .insert(siteSpeciesTable)
    .values({ siteId, speciesId, choice })
    .onConflictDoUpdate({ target: [siteSpeciesTable.siteId, siteSpeciesTable.speciesId], set: { choice } })
    .run();
  cache = new Map();
  return true;
};

/** The model classes allowed on a site, "Unknown" included. */
export const allowedClasses = (siteId: number) => {
  const known = cache.get(siteId);
  if (known) return known;

  const names = new Map(
    useDrizzle()
      .select()
      .from(speciesTable)
      .all()
      .map(row => [row.id, row.englishName]),
  );
  const allowed = [
    ...listSiteSpecies(siteId).flatMap(item =>
      item.allowed ? [classIndex.get(names.get(item.id) ?? '')].filter(index => index !== undefined) : [],
    ),
    UNKNOWN,
  ];
  // A site without any species would be left with only "Unknown": the full model list takes over again.
  const result = allowed.length > 1 ? allowed : ALL_CLASSES;
  cache.set(siteId, result);
  return result;
};

type Position = { latitude: number | null; longitude: number | null };

/** After saving a site: new list if its position changed. Returns GBIF's error, if any. */
export const updateSpeciesIfMoved = async (
  before: Position | undefined,
  site: Position & { id: number },
  t: Translate = translator(),
) => {
  if (before?.latitude === site.latitude && before?.longitude === site.longitude) return null;
  if (!before && site.latitude === null) return null;
  try {
    await refreshSiteSpecies(site.id);
    return null;
  } catch (error) {
    // The old position's list is no longer valid: back to the full model list.
    const db = useDrizzle();
    db.update(siteSpeciesTable).set({ occurrences: 0 }).where(eq(siteSpeciesTable.siteId, site.id)).run();
    db.update(siteTable).set({ speciesFetchedAt: null }).where(eq(siteTable.id, site.id)).run();
    cache = new Map();
    return t('errors.gbifUnavailableKeepingFullList', { message: (error as Error).message });
  }
};
