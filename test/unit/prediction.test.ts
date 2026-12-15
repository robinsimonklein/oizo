import { describe, expect, it } from 'vitest';
import { rankSpecies } from '../../server/utils/prediction';

const CLASSES = ['Pie', 'Geai', 'Corneille', 'Choucas'];

describe('meilleures espèces', () => {
  it('classe les espèces de la plus probable à la moins probable', () => {
    const logits = [Math.log(0.5), Math.log(0.3), Math.log(0.15), Math.log(0.05)];

    const top = rankSpecies(logits, CLASSES, undefined, 3);

    expect(top.map(item => item.species)).toEqual(['Pie', 'Geai', 'Corneille']);
    expect(top.map(item => item.score)).toEqual([expect.closeTo(0.5), expect.closeTo(0.3), expect.closeTo(0.15)]);
  });

  it('prend la meilleure espèce autorisée sans gonfler sa probabilité', () => {
    // Model probabilities: 0.6, 0.3 and 0.1.
    const [best] = rankSpecies([Math.log(0.6), Math.log(0.3), Math.log(0.1)], CLASSES, new Set(['Geai', 'Corneille']));

    expect(best).toEqual({ species: 'Geai', score: expect.closeTo(0.3) });
  });

  it('ne garde que les espèces autorisées', () => {
    const top = rankSpecies([Math.log(0.6), Math.log(0.3), Math.log(0.1)], CLASSES, new Set(['Geai', 'Corneille']));

    expect(top.map(item => item.species)).toEqual(['Geai', 'Corneille']);
  });

  it('additionne les classes d’une même espèce', () => {
    // Two classes of the world model became one species of the IOC list (Crested caracara).
    const top = rankSpecies([Math.log(0.4), Math.log(0.35), Math.log(0.25)], ['Pie', 'Geai', 'Geai']);

    expect(top).toEqual([
      { species: 'Geai', score: expect.closeTo(0.6) },
      { species: 'Pie', score: expect.closeTo(0.4) },
    ]);
  });

  it('garde toujours une classe qui n’est pas une espèce, même avec une liste d’espèces', () => {
    const top = rankSpecies([Math.log(0.7), Math.log(0.2), Math.log(0.1)], [null, 'Pie', 'Geai'], new Set(['Pie']));

    expect(top).toEqual([
      { species: null, score: expect.closeTo(0.7) },
      { species: 'Pie', score: expect.closeTo(0.2) },
    ]);
  });
});
