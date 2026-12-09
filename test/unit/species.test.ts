import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import species from '../../server/database/species.json';
import { speciesTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { nameColumn, seedSpecies, speciesName } from '../../server/utils/species';
import { LOCALES } from '../../shared/utils/locale';

describe('noms d’espèces', () => {
  it('donne un nom français et latin à chaque classe du modèle, sauf « Unknown »', () => {
    expect(species).toHaveLength(707);
    expect(species.filter(label => !label.fr || !label.scientific).map(label => label.en)).toEqual(['Unknown']);
  });

  it('n’a pas de doublon', () => {
    expect(new Set(species.map(label => label.en)).size).toBe(species.length);
    expect(new Set(species.flatMap(label => label.fr ?? [])).size).toBe(species.length - 1);
  });

  it('associe les espèces communes du jardin à leur nom', () => {
    const french = (en: string) => species.find(label => label.en === en)?.fr;

    expect(french('Eurasian magpie')).toBe('Pie bavarde');
    expect(french('European robin')).toBe('Rougegorge familier');
    expect(french('Great tit')).toBe('Mésange charbonnière');
  });

  it('a un nom allemand et espagnol pour chaque espèce', () => {
    const names = (key: 'de' | 'es', en: string) => species.find(label => label.en === en)?.[key];
    expect(names('de', 'Eurasian magpie')).toBe('Elster');
    expect(names('es', 'Eurasian magpie')).toBe('Urraca común');
    expect(names('de', 'Feral pigeon')).toBe('Stadttaube');
    expect(species.filter(label => label.fr && (!label.de || !label.es))).toEqual([]);
  });

  it('remplit le référentiel sans doublon, même rejoué', () => {
    seedSpecies();
    seedSpecies();

    expect(useDrizzle().select().from(speciesTable).all()).toHaveLength(706);
  });

  it('écrit chaque nom dans sa langue', () => {
    seedSpecies();
    const row = useDrizzle().select().from(speciesTable).where(eq(speciesTable.englishName, 'Eurasian magpie')).get()!;

    expect(LOCALES.map(locale => speciesName(row, locale))).toEqual([
      'Eurasian magpie',
      'Pie bavarde',
      'Elster',
      'Urraca común',
    ]);
    expect(
      LOCALES.map(
        locale =>
          useDrizzle()
            .select({ name: nameColumn(locale) })
            .from(speciesTable)
            .where(eq(speciesTable.id, row.id))
            .get()!.name,
      ),
    ).toEqual(['Eurasian magpie', 'Pie bavarde', 'Elster', 'Urraca común']);
  });
});
