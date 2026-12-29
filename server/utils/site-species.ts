import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { compareNames } from '../../shared/utils/format';
import { DEFAULT_LOCALE, type Locale, type Translate } from '../../shared/utils/locale';
import type { ModelRegion } from '../../shared/utils/model';
import { areaCoordinate, type SiteSpecies } from '../../shared/utils/site';
import gbif from '../database/gbif.json';
import { siteSpeciesTable, siteTable, speciesTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { selectedSpec } from './model-catalog';
import { regionSpecies } from './model-classes';
import { speciesName } from './species';
import { translator } from './i18n';
import { consola } from 'consola';

const logger = consola.withTag('site-species');

// The species that can be seen on a site come from GBIF (https://www.gbif.org): those observed since 2015 within
// 25 km, at least 20 times to rule out typos and strays. The model then only chooses
// among them. Without coordinates, or until GBIF has answered, no region is assumed: every species of the model is allowed. Choices
// made by hand always take precedence. The same observations month by month say how common a species is around the site
// at a time of year (`seasonal-rarity.ts`). They are kept for every species of the reference, whichever model is chosen:
// a species set by hand, or seen with another model, keeps them.

export const RADIUS_KM = 25;
export const MIN_OCCURRENCES = 20;
const SINCE_YEAR = 2015;

const gbifKeys = gbif as Record<string, number>;

const occurrencesSchema = z.object({
  count: z.number(),
  facets: z.array(z.object({ counts: z.array(z.object({ name: z.string(), count: z.number() })) })),
});

/** Bird observations around a point (`total`), and those of each species (GBIF key), over the years or in one month. */
const searchGbif = async (latitude: number, longitude: number, month?: number) => {
  const url = new URL('https://api.gbif.org/v1/occurrence/search');
  url.searchParams.set('geoDistance', `${areaCoordinate(latitude)},${areaCoordinate(longitude)},${RADIUS_KM}km`);
  // Class of birds in GBIF's taxonomy.
  url.searchParams.set('classKey', '212');
  url.searchParams.set('year', `${SINCE_YEAR},${new Date().getFullYear()}`);
  if (month) url.searchParams.set('month', String(month));
  url.searchParams.set('limit', '0');
  url.searchParams.set('facet', 'speciesKey');
  url.searchParams.set('facetLimit', '2000');
  url.searchParams.set('facetMincount', '1');

  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`GBIF answered ${response.status}`);
  const { count, facets } = occurrencesSchema.parse(await response.json());

  return { total: count, counts: new Map((facets[0]?.counts ?? []).map(({ name, count }) => [Number(name), count])) };
};

/** Number of observations of each bird species (GBIF key) around a point. */
export const fetchOccurrences = async (latitude: number, longitude: number) =>
  (await searchGbif(latitude, longitude)).counts;

/**
 * The same, month by month (January first), with every bird observation of each month: twelve questions, three at a
 * time so as not to burden GBIF.
 */
export const fetchMonthlyOccurrences = async (latitude: number, longitude: number) => {
  const answers: Awaited<ReturnType<typeof searchGbif>>[] = [];
  for (let month = 1; month <= 12; month += 3) {
    answers.push(...(await Promise.all([0, 1, 2].map(offset => searchGbif(latitude, longitude, month + offset)))));
  }
  const bySpecies = new Map<number, number[]>();
  answers.forEach(({ counts }, month) => {
    for (const [key, count] of counts) {
      const months = bySpecies.get(key) ?? Array.from({ length: 12 }, () => 0);
      months[month] = count;
      bySpecies.set(key, months);
    }
  });
  return { totals: answers.map(({ total }) => total), bySpecies };
};

let cache = new Map<string, ReadonlySet<string> | undefined>();

/**
 * Fetches from GBIF the species observed around the site. Without coordinates, every species of the model is allowed. Choices
 * made by hand are kept.
 */
export const refreshSiteSpecies = async (siteId: number) => {
  const db = useDrizzle();
  const site = db.select().from(siteTable).where(eq(siteTable.id, siteId)).get();
  if (!site) return;

  const placed = site.latitude !== null && site.longitude !== null;
  const [occurrences, monthly] = placed
    ? await Promise.all([
        fetchOccurrences(site.latitude!, site.longitude!),
        fetchMonthlyOccurrences(site.latitude!, site.longitude!),
      ])
    : [];

  db.transaction(tx => {
    // Moved again or deleted while GBIF was answering: this answer is about somewhere else.
    const now = tx.select().from(siteTable).where(eq(siteTable.id, siteId)).get();
    if (now?.latitude !== site.latitude || now.longitude !== site.longitude) return;
    tx.update(siteSpeciesTable).set({ occurrences: 0, months: null }).where(eq(siteSpeciesTable.siteId, siteId)).run();
    if (occurrences && monthly) {
      for (const row of tx.select().from(speciesTable).all()) {
        const key = gbifKeys[row.englishName] ?? 0;
        const count = occurrences.get(key) ?? 0;
        const months = monthly.bySpecies.get(key) ?? null;
        if (!count && !months) continue;
        tx.insert(siteSpeciesTable)
          .values({ siteId, speciesId: row.id, occurrences: count, months })
          .onConflictDoUpdate({
            target: [siteSpeciesTable.siteId, siteSpeciesTable.speciesId],
            set: { occurrences: count, months },
          })
          .run();
      }
    }
    // Without observation or choice, a row says nothing.
    tx.delete(siteSpeciesTable)
      .where(
        and(
          eq(siteSpeciesTable.siteId, siteId),
          eq(siteSpeciesTable.occurrences, 0),
          isNull(siteSpeciesTable.months),
          isNull(siteSpeciesTable.choice),
        ),
      )
      .run();
    tx.update(siteTable)
      .set({ speciesFetchedAt: occurrences ? new Date() : null, monthTotals: monthly?.totals ?? null })
      .where(eq(siteTable.id, siteId))
      .run();
  });
  cache = new Map();
};

/**
 * Asks GBIF again for the placed sites that lack its observations month by month (a site from before them, or GBIF did
 * not answer), one after the other. Returns the sites GBIF did not answer for, with its error.
 */
export const refreshMissingMonths = async () => {
  const sites = useDrizzle()
    .select({ id: siteTable.id })
    .from(siteTable)
    .where(and(isNotNull(siteTable.latitude), isNotNull(siteTable.longitude), isNull(siteTable.monthTotals)))
    .all();
  const failures: { siteId: number; message: string }[] = [];
  for (const { id } of sites) {
    try {
      await refreshSiteSpecies(id);
    } catch (error) {
      failures.push({ siteId: id, message: (error as Error).message });
    }
  }
  return failures;
};

/** The species the models of a region know (the chosen model's by default), and which ones it can suggest on this site. */
export const listSiteSpecies = (
  siteId: number,
  locale: Locale = DEFAULT_LOCALE,
  region: ModelRegion = selectedSpec().region,
): SiteSpecies[] => {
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
  const known = regionSpecies(region);

  return db
    .select()
    .from(speciesTable)
    .all()
    .filter(({ englishName }) => known.has(englishName))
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

/**
 * The species the models of a region may suggest on a site (the chosen model's by default), by English name; undefined
 * when they all may.
 */
export const allowedSpecies = (siteId: number, region: ModelRegion = selectedSpec().region) => {
  const key = `${siteId}:${region}`;
  if (cache.has(key)) return cache.get(key);

  const names = new Map(
    useDrizzle()
      .select()
      .from(speciesTable)
      .all()
      .map(row => [row.id, row.englishName]),
  );
  const allowed = new Set(
    listSiteSpecies(siteId, DEFAULT_LOCALE, region).flatMap(item => (item.allowed ? [names.get(item.id)!] : [])),
  );
  // A site without any species would leave the model nothing to say: the full list takes over again.
  const result = allowed.size ? allowed : undefined;
  cache.set(key, result);
  return result;
};

type Position = { latitude: number | null; longitude: number | null };

/** How long saving a site waits for GBIF, which can take much longer than that. */
const GBIF_PATIENCE = 2_000;

/**
 * After saving a site: new list if its position changed. Returns GBIF's error, if it comes soon; a slower answer is
 * taken into account when it arrives, without holding the save.
 */
export const updateSpeciesIfMoved = async (
  before: Position | undefined,
  site: Position & { id: number },
  t: Translate = translator(),
) => {
  if (before?.latitude === site.latitude && before?.longitude === site.longitude) return null;
  if (!before && site.latitude === null) return null;

  // The old position's list is no longer valid: the full model list, until GBIF has answered for the new one.
  const db = useDrizzle();
  db.update(siteSpeciesTable).set({ occurrences: 0, months: null }).where(eq(siteSpeciesTable.siteId, site.id)).run();
  db.update(siteTable).set({ speciesFetchedAt: null, monthTotals: null }).where(eq(siteTable.id, site.id)).run();
  cache = new Map();

  const update = refreshSiteSpecies(site.id).then(
    () => null,
    (error: Error) => {
      logger.warn(`site ${site.id}: ${error.message}`);
      return t('errors.gbifUnavailableKeepingFullList', { message: error.message });
    },
  );
  let timer: ReturnType<typeof setTimeout>;
  const patience = new Promise<null>(resolve => (timer = setTimeout(resolve, GBIF_PATIENCE, null)));
  return Promise.race([update, patience]).finally(() => clearTimeout(timer));
};
