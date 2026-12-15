import { eq, isNotNull } from 'drizzle-orm';
import gbif from '../database/gbif.json';
import { MODEL_REGIONS, type ModelRegion } from '../../shared/utils/model';
import { siteSpeciesTable, siteTable, speciesTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { regionSpecies } from './model-classes';

/** The share of the observations around the sites a region's models must know to be recommended. */
export const ENOUGH_COVERAGE = 0.9;

const gbifKeys = gbif as Record<string, number>;

/**
 * The region recommended for the placed sites, from the GBIF observations around each (`site-species.ts`): for each
 * site, the share of the observations that are of species the region's models know, averaged over the sites. The first
 * region of `MODEL_REGIONS` that knows enough of them (`ENOUGH_COVERAGE`), Europe first, since its models are the most
 * accurate there: around Paris they do not know the Rose-ringed parakeet, and still know 96 % of the birds. Otherwise
 * the one that knows the most. Null until GBIF has answered for a site.
 */
export const recommendedRegion = (): ModelRegion | null => {
  const rows = useDrizzle()
    .select({
      siteId: siteSpeciesTable.siteId,
      englishName: speciesTable.englishName,
      occurrences: siteSpeciesTable.occurrences,
    })
    .from(siteSpeciesTable)
    .innerJoin(speciesTable, eq(speciesTable.id, siteSpeciesTable.speciesId))
    .innerJoin(siteTable, eq(siteTable.id, siteSpeciesTable.siteId))
    .where(isNotNull(siteTable.speciesFetchedAt))
    .all();

  // The observations of each site by GBIF taxon: two species of the reference can be one taxon there (Feral and Rock
  // pigeon, Common moorhen and gallinule), with the same observations, counted once.
  const sites = new Map<number, Map<number | string, { occurrences: number; species: string[] }>>();
  for (const { siteId, englishName, occurrences } of rows) {
    const taxa = sites.get(siteId) ?? new Map<number | string, { occurrences: number; species: string[] }>();
    sites.set(siteId, taxa);
    const key = gbifKeys[englishName] ?? englishName;
    const taxon = taxa.get(key) ?? { occurrences, species: [] };
    taxon.species.push(englishName);
    taxa.set(key, taxon);
  }
  if (!sites.size) return null;

  const share = (region: ModelRegion) => {
    const known = regionSpecies(region);
    let sum = 0;
    for (const taxa of sites.values()) {
      let total = 0;
      let covered = 0;
      for (const { occurrences, species } of taxa.values()) {
        total += occurrences;
        if (species.some(name => known.has(name))) covered += occurrences;
      }
      sum += total ? covered / total : 0;
    }
    return sum / sites.size;
  };

  const shares = MODEL_REGIONS.map(region => ({ region, share: share(region) }));
  const enough = shares.find(({ share }) => share >= ENOUGH_COVERAGE);
  if (enough) return enough.region;
  let best = shares[0]!;
  for (const candidate of shares) if (candidate.share > best.share) best = candidate;
  return best.region;
};
