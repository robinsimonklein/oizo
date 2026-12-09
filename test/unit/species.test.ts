import { describe, expect, it } from 'vitest';
import species from '../../server/database/species.json';
import { speciesTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { seedSpecies } from '../../server/utils/species';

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

  it('remplit le référentiel sans doublon, même rejoué', () => {
    seedSpecies();
    seedSpecies();

    expect(useDrizzle().select().from(speciesTable).all()).toHaveLength(706);
  });
});
