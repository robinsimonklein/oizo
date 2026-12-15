import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import species from '../../server/database/species.json';
import { speciesTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { modelClasses, regionSpecies } from '../../server/utils/model-classes';
import { nameColumn, seedSpecies, speciesName } from '../../server/utils/species';
import { LOCALES } from '../../shared/utils/locale';
import { MODEL_REGIONS } from '../../shared/utils/model';

describe('classes des modèles', () => {
  it('donne aux modèles européens 707 classes, dont « Unknown » qui n’est pas une espèce', () => {
    expect(modelClasses('europe')).toHaveLength(707);
    expect(modelClasses('europe').filter(name => name === null)).toHaveLength(1);
    expect(regionSpecies('europe').size).toBe(706);
  });

  it('donne aux modèles du monde les 1 486 oiseaux d’iNaturalist 2021, dont certains sont la même espèce', () => {
    expect(modelClasses('world')).toHaveLength(1486);
    expect(modelClasses('world')).not.toContain(null);
    expect(regionSpecies('world').size).toBe(1481);
    expect(modelClasses('world').filter(name => name === 'American crow')).toHaveLength(2);
  });

  it('trouve chaque classe dans le référentiel, et chaque espèce du référentiel dans une région', () => {
    const names = new Set(species.map(label => label.en));
    for (const region of MODEL_REGIONS) expect([...regionSpecies(region)].filter(name => !names.has(name))).toEqual([]);
    expect(species.filter(({ en }) => MODEL_REGIONS.every(region => !regionSpecies(region).has(en)))).toEqual([]);
  });

  it('partage les espèces communes aux deux régions', () => {
    for (const name of ['Great tit', 'European robin', 'House sparrow', 'Eurasian blue tit']) {
      expect(regionSpecies('europe').has(name) && regionSpecies('world').has(name)).toBe(true);
    }
    expect(regionSpecies('world').has('Northern cardinal')).toBe(true);
    expect(regionSpecies('europe').has('Northern cardinal')).toBe(false);
  });
});

describe('noms d’espèces', () => {
  it('donne un nom latin, français, allemand et espagnol à chaque espèce', () => {
    expect(species).toHaveLength(1788);
    expect(species.filter(label => !label.scientific || !label.fr || !label.de || !label.es)).toEqual([]);
  });

  it('n’a pas de doublon', () => {
    expect(new Set(species.map(label => label.en)).size).toBe(species.length);
    expect(new Set(species.map(label => label.fr)).size).toBe(species.length);
  });

  it('associe les espèces communes du jardin à leur nom', () => {
    const french = (en: string) => species.find(label => label.en === en)?.fr;

    expect(french('Eurasian magpie')).toBe('Pie bavarde');
    expect(french('European robin')).toBe('Rougegorge familier');
    expect(french('Great tit')).toBe('Mésange charbonnière');
    expect(french('Northern cardinal')).toBe('Cardinal rouge');
    expect(french('Rainbow lorikeet')).toBe('Loriquet arc-en-ciel');
  });

  it('a un nom allemand et espagnol pour chaque espèce', () => {
    const names = (key: 'de' | 'es', en: string) => species.find(label => label.en === en)?.[key];
    expect(names('de', 'Eurasian magpie')).toBe('Elster');
    expect(names('es', 'Eurasian magpie')).toBe('Urraca común');
    expect(names('de', 'Feral pigeon')).toBe('Stadttaube');
    expect(names('es', "Woodhouse's scrub jay")).toBe('Chara de Woodhouse');
  });

  it('remplit le référentiel sans doublon, même rejoué', () => {
    seedSpecies();
    seedSpecies();

    expect(useDrizzle().select().from(speciesTable).all()).toHaveLength(1788);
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
