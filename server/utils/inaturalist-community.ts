import { inArray } from 'drizzle-orm';
import { defineCachedFunction } from 'nitro/cache';
import type { InaturalistCommunity, TaxonRank } from '../../shared/utils/inaturalist';
import type { Locale } from '../../shared/utils/locale';
import { speciesTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { publicObservations } from './integrations/inaturalist';
import { speciesName } from './species';

/** An observation sent, and what iNaturalist was told: the species, or only its genus or family. */
export type ObservationTold = { observationId: number; speciesId: number; taxonRank: TaxonRank };

// What iNaturalist's community says of the observations sent: read when a page asks, and kept a few minutes so that
// going from one to the next does not ask again. The species told is part of the key: a bird corrected there is asked
// about anew. Neither a failure nor an answer that lacks one (just sent, not there yet) is kept.
const askedObservations = defineCachedFunction(
  (sent: ObservationTold[], locale: Locale) =>
    publicObservations(
      sent.map(item => item.observationId),
      locale,
    ),
  {
    name: 'inaturalist-community',
    maxAge: 5 * 60,
    validate: ({ value }, { args: [sent] }) => value?.length === sent.length,
    getKey: (sent, locale) =>
      [
        locale,
        ...sent.map(({ observationId, speciesId, taxonRank }) => `${observationId}-${speciesId}-${taxonRank}`),
      ].join(':'),
  },
);

/** iNaturalist's rank of a species; below are its subspecies, above its genus, its family... */
const SPECIES_RANK = 10;

/** The scientific name of the species a taxon is, or belongs to; nothing for a genus, a family... */
export const speciesOf = ({ name, rank_level: rank }: { name: string; rank_level: number }) => {
  if (rank > SPECIES_RANK) return null;
  return rank < SPECIES_RANK ? name.split(' ').slice(0, 2).join(' ') : name;
};

/** What the community says of observations. Those iNaturalist no longer has, or cannot tell about now, are left out. */
export const inaturalistCommunity = async (
  sent: ObservationTold[],
  locale: Locale,
): Promise<InaturalistCommunity[]> => {
  if (!sent.length) return [];
  // iNaturalist away, the page still says what was sent.
  const observations = await askedObservations(sent, locale).catch(() => []);

  // Under the names used here, when the species is one of ours.
  const names = observations.flatMap(({ identifications }) =>
    identifications.flatMap(item => speciesOf(item.taxon) ?? []),
  );
  const ours = names.length
    ? useDrizzle().select().from(speciesTable).where(inArray(speciesTable.scientificName, names)).all()
    : [];

  return observations.map(observation => ({
    observationId: observation.id,
    taxonRank: sent.find(item => item.observationId === observation.id)?.taxonRank ?? 'species',
    grade: observation.quality_grade,
    faves: observation.faves_count,
    comments: observation.comments_count,
    identifications: observation.identifications
      // The observer's own is what Oizo sent; one changed since no longer counts.
      .filter(item => item.current && !item.own_observation && !item.hidden)
      .map(item => {
        const scientificName = speciesOf(item.taxon);
        const species = ours.find(row => row.scientificName === scientificName);
        return {
          login: item.user.login,
          at: item.created_at,
          name: species ? speciesName(species, locale) : (item.taxon.preferred_common_name ?? item.taxon.name),
          scientificName,
          speciesId: species?.id ?? null,
          disagrees: !!item.disagreement,
        };
      }),
  }));
};
