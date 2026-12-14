import { sql } from 'drizzle-orm';
import species from '../database/species.json';
import { speciesTable } from '../database/schema';
import type { Locale } from '../../shared/utils/locale';
import { useDrizzle } from './drizzle';

/**
 * Fills the species reference (IOC names, https://worldbirdnames.org, CC BY 3.0): the species of every model, whichever
 * is chosen, so that changing model keeps each species and its history. Can be replayed without duplicates.
 */
export const seedSpecies = () => {
  const rows = species.map(({ en, scientific, fr, de, es }) => ({
    englishName: en,
    scientificName: scientific,
    frenchName: fr,
    germanName: de,
    spanishName: es,
  }));

  useDrizzle()
    .insert(speciesTable)
    .values(rows)
    .onConflictDoUpdate({
      target: speciesTable.englishName,
      set: {
        scientificName: sql`excluded.scientific_name`,
        frenchName: sql`excluded.french_name`,
        germanName: sql`excluded.german_name`,
        spanishName: sql`excluded.spanish_name`,
      },
    })
    .run();
};

type SpeciesNames = { englishName: string; frenchName: string; germanName: string; spanishName: string };

/** The column holding species names in a language, to select or sort by. */
export const nameColumn = (locale: Locale) =>
  ({
    en: speciesTable.englishName,
    fr: speciesTable.frenchName,
    de: speciesTable.germanName,
    es: speciesTable.spanishName,
  })[locale];

/** A species' name in a language: the IOC name in English, French, German or Spanish. */
export const speciesName = (species: SpeciesNames, locale: Locale) =>
  ({
    en: species.englishName,
    fr: species.frenchName,
    de: species.germanName,
    es: species.spanishName,
  })[locale];

/**
 * The name written as a sub-label in Frigate, whatever the language of the interface: the IOC English name, the one
 * the model uses for its classes. Frigate has a single sub-label per event; a language that depends on who reviewed
 * a visit would make it inconsistent.
 */
export const subLabelName = (species: SpeciesNames) => species.englishName;
