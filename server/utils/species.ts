import { sql } from 'drizzle-orm';
import species from '../database/species.json';
import { speciesTable } from '../database/schema';
import type { Locale } from '../../shared/utils/locale';
import { useDrizzle } from './drizzle';

/** Fills the species reference (IOC names, https://worldbirdnames.org, CC BY 3.0). Can be replayed without duplicates. */
export const seedSpecies = () => {
  const rows = species.flatMap(({ en, scientific, fr }) =>
    // The model's "Unknown" class is not a species.
    fr ? [{ englishName: en, scientificName: scientific, frenchName: fr }] : [],
  );

  useDrizzle()
    .insert(speciesTable)
    .values(rows)
    .onConflictDoUpdate({
      target: speciesTable.englishName,
      set: { scientificName: sql`excluded.scientific_name`, frenchName: sql`excluded.french_name` },
    })
    .run();
};

type SpeciesNames = { englishName: string; frenchName: string };

/** A species' name in a language: the IOC English name, or the IOC French one. */
export const speciesName = (species: SpeciesNames, locale: Locale) =>
  locale === 'fr' ? species.frenchName : species.englishName;

/** The column holding species names in a language, to select or sort by. */
export const nameColumn = (locale: Locale) => (locale === 'fr' ? speciesTable.frenchName : speciesTable.englishName);

/**
 * The name written as a sub-label in Frigate, whatever the language of the interface: the IOC English name, the one
 * the model uses for its classes. Frigate has a single sub-label per event; a language that depends on who reviewed
 * a visit would make it inconsistent.
 */
export const subLabelName = (species: SpeciesNames) => species.englishName;
