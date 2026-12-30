import { defineCachedFunction } from 'nitro/cache';
import type { WiderTaxon } from '../../shared/utils/inaturalist';
import type { Locale } from '../../shared/utils/locale';
import { publicTaxonAncestors } from './integrations/inaturalist';

/**
 * The genus and the family of a species at iNaturalist, for a bird sent under a name one is sure of. Empty when
 * iNaturalist names the species otherwise. They hardly ever change: kept a month; a failure is not.
 */
export const widerTaxa = defineCachedFunction(
  async (scientificName: string, locale: Locale): Promise<WiderTaxon[]> => {
    const ancestors = await publicTaxonAncestors(scientificName, locale);
    return (['genus', 'family'] as const).flatMap(rank => {
      const taxon = ancestors.find(item => item.rank === rank);
      return taxon ? [{ rank, id: taxon.id, name: taxon.name, commonName: taxon.preferred_common_name ?? null }] : [];
    });
  },
  {
    name: 'inaturalist-taxa',
    maxAge: 30 * 24 * 60 * 60,
    getKey: (scientificName, locale) => `${locale}:${scientificName}`,
  },
);
