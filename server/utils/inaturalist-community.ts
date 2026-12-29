import { inArray } from 'drizzle-orm';
import type { InaturalistCommunity } from '../../shared/utils/inaturalist';
import type { Locale } from '../../shared/utils/locale';
import { speciesTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { type PublicObservation, publicObservations } from './integrations/inaturalist';
import { speciesName } from './species';

// What iNaturalist's community says of the observations sent: read when a visit's page asks, and kept a few minutes so
// that going from one visit to the next does not ask again.
const KEPT = 5 * 60 * 1000;
const known = new Map<string, { at: number; observation: PublicObservation }>();

/** iNaturalist's rank of a species; below are its subspecies, above its genus, its family... */
const SPECIES_RANK = 10;

/** The scientific name of the species a taxon is, or belongs to; nothing for a genus, a family... */
const speciesOf = ({ name, rank_level: rank }: { name: string; rank_level: number }) => {
  if (rank > SPECIES_RANK) return null;
  return rank < SPECIES_RANK ? name.split(' ').slice(0, 2).join(' ') : name;
};

/** What the community says of observations. Those iNaturalist no longer has, or cannot tell about now, are left out. */
export const inaturalistCommunity = async (ids: number[], locale: Locale): Promise<InaturalistCommunity[]> => {
  const now = Date.now();
  for (const [key, { at }] of known) if (now - at > KEPT) known.delete(key);
  const missing = ids.filter(id => !known.has(`${locale}:${id}`));
  if (missing.length) {
    // iNaturalist away, the visit's page still says what was sent.
    const found = await publicObservations(missing, locale).catch(() => []);
    for (const observation of found) known.set(`${locale}:${observation.id}`, { at: now, observation });
  }
  const observations = ids.flatMap(id => known.get(`${locale}:${id}`)?.observation ?? []);

  // Under the names used here, when the species is one of ours.
  const names = observations.flatMap(({ identifications }) =>
    identifications.flatMap(item => speciesOf(item.taxon) ?? []),
  );
  const ours = names.length
    ? useDrizzle().select().from(speciesTable).where(inArray(speciesTable.scientificName, names)).all()
    : [];

  return observations.map(observation => ({
    observationId: observation.id,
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

/** Asks iNaturalist again next time, about one observation that just changed there, or all. */
export const forgetCommunity = (observationId?: number) => {
  for (const key of known.keys()) if (!observationId || key.endsWith(`:${observationId}`)) known.delete(key);
};
