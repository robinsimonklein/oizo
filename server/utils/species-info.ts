import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import type { SpeciesInfo, SpeciesTraits } from '../../shared/utils/species';
import { speciesInfoTable, speciesTable } from '../database/schema';
import traits from '../database/traits.json';
import { useDrizzle } from './drizzle';

// Wikimedia asks for a User-Agent that says who is calling (https://meta.wikimedia.org/wiki/User-Agent_policy).
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;

// Red List categories, by Wikidata item.
const IUCN: Record<string, string> = {
  Q211005: 'LC',
  Q719675: 'NT',
  Q278113: 'VU',
  Q11394: 'EN',
  Q219127: 'CR',
  Q239509: 'EW',
  Q237350: 'EX',
  Q3245245: 'DD',
};

// SPARQL results: one row per combination, each variable bound or absent.
const wikidataSchema = z.object({
  results: z.object({ bindings: z.array(z.record(z.string(), z.object({ value: z.string() }).optional())) }),
});
const wikipediaSchema = z.object({
  query: z
    .object({
      pages: z
        .record(
          z.string(),
          z.object({ extract: z.string().optional(), thumbnail: z.object({ source: z.string() }).optional() }),
        )
        .optional(),
    })
    .optional(),
});

/** The species' Wikidata item (by its scientific name), its IUCN status, its measurements and its Wikipedia article in the language. */
export const fetchWikidata = async (scientificName: string, locale: Locale = DEFAULT_LOCALE) => {
  const query = `SELECT ?item ?status ?length ?wingspan ?article WHERE {
    ?item wdt:P225 ${JSON.stringify(scientificName)}.
    OPTIONAL { ?item wdt:P141 ?status }
    OPTIONAL { ?item p:P2043/psn:P2043/wikibase:quantityAmount ?length }
    OPTIONAL { ?item p:P2050/psn:P2050/wikibase:quantityAmount ?wingspan }
    OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://${locale}.wikipedia.org/> }
  }`;
  const url = new URL('https://query.wikidata.org/sparql');
  url.searchParams.set('query', query);
  const response = await fetch(url, {
    headers: { accept: 'application/sparql-results+json', 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Wikidata answered ${response.status}`);
  const { bindings } = wikidataSchema.parse(await response.json()).results;
  if (!bindings.length) return null;

  const last = (value?: string) => value?.split('/').pop() ?? null;
  // Several published measurements: the median, in centimeters (Wikidata normalizes them to meters).
  const median = (key: string) => {
    const values = [...new Set(bindings.flatMap(row => (row[key] ? [Number(row[key]!.value)] : [])))].sort(
      (a, b) => a - b,
    );
    return values.length ? Math.round(values[Math.floor(values.length / 2)]! * 1000) / 10 : null;
  };
  const first = bindings[0]!;
  return {
    wikidataId: last(first.item?.value),
    iucnStatus: IUCN[last(bindings.find(row => row.status)?.status?.value) ?? ''] ?? null,
    lengthCm: median('length'),
    wingspanCm: median('wingspan'),
    wikipediaUrl: bindings.find(row => row.article)?.article?.value ?? null,
  };
};

/** The introduction of the Wikipedia article and its main image. */
export const fetchWikipedia = async (articleUrl: string) => {
  const title = decodeURIComponent(new URL(articleUrl).pathname.replace('/wiki/', ''));
  // The article's own wiki: its language is the one of the address.
  const url = new URL('/w/api.php', articleUrl);
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    prop: 'extracts|pageimages',
    exintro: '1',
    explaintext: '1',
    exchars: '900',
    piprop: 'thumbnail',
    pithumbsize: '640',
    redirects: '1',
    titles: title,
  }).toString();
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
  const pages = wikipediaSchema.parse(await response.json()).query?.pages;
  const page = pages ? Object.values(pages)[0] : undefined;
  return { extract: page?.extract?.trim() || null, imageUrl: page?.thumbnail?.source ?? null };
};

/**
 * What is known about a species outside the feeder. Reread at most once a month; if Wikidata or Wikipedia do not
 * answer, the last known version is used (or nothing).
 */
export const speciesInfo = async (
  speciesId: number,
  locale: Locale = DEFAULT_LOCALE,
  now = new Date(),
): Promise<SpeciesInfo | null> => {
  const db = useDrizzle();
  const species = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get();
  if (!species?.scientificName) return null;

  const cached = db
    .select()
    .from(speciesInfoTable)
    .where(and(eq(speciesInfoTable.speciesId, speciesId), eq(speciesInfoTable.locale, locale)))
    .get();
  if (cached && now.getTime() - cached.fetchedAt.getTime() < MAX_AGE) return toInfo(cached);

  try {
    const wikidata = await fetchWikidata(species.scientificName, locale);
    const wikipedia = wikidata?.wikipediaUrl ? await fetchWikipedia(wikidata.wikipediaUrl) : null;
    const row = {
      speciesId,
      locale,
      wikidataId: wikidata?.wikidataId ?? null,
      iucnStatus: wikidata?.iucnStatus ?? null,
      lengthCm: wikidata?.lengthCm ?? null,
      wingspanCm: wikidata?.wingspanCm ?? null,
      wikipediaUrl: wikidata?.wikipediaUrl ?? null,
      extract: wikipedia?.extract ?? null,
      imageUrl: wikipedia?.imageUrl ?? null,
      fetchedAt: now,
    };
    db.insert(speciesInfoTable)
      .values(row)
      .onConflictDoUpdate({ target: [speciesInfoTable.speciesId, speciesInfoTable.locale], set: row })
      .run();
    return toInfo(row);
  } catch (error) {
    console.warn(`[species-info] ${species.scientificName}: ${(error as Error).message}`);
    return cached ? toInfo(cached) : null;
  }
};

const toInfo = ({
  speciesId: _,
  locale: ___,
  fetchedAt: __,
  ...info
}: typeof speciesInfoTable.$inferSelect): SpeciesInfo => info;

/** AVONET traits (mass, wing, diet, migration) of a species of the model. */
export const speciesTraits = (englishName: string): SpeciesTraits | null =>
  (traits as Record<string, SpeciesTraits>)[englishName] ?? null;
