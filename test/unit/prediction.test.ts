import { describe, expect, it } from 'vitest';
import france from '../../server/database/france.json';
import species from '../../server/database/species.json';
import { ALLOWED_CLASSES, bestClass } from '../../server/utils/prediction';
import { classOf } from '../helpers';

describe('espèces de France', () => {
  it('ne liste que des espèces connues du modèle, sans doublon', () => {
    const known = new Set(species.map(label => label.en));

    expect(france.filter(name => !known.has(name))).toEqual([]);
    expect(new Set(france).size).toBe(france.length);
    expect(ALLOWED_CLASSES).toHaveLength(france.length + 1);
  });

  it.each(['Pie bavarde', 'Mésange charbonnière', 'Rougegorge familier', 'Moineau domestique'])('garde %s', name => {
    expect(ALLOWED_CLASSES).toContain(classOf(name));
  });

  it.each(['Corbeau familier', 'Mésange nord-africaine', 'Merle d’Amérique'])('écarte %s', name => {
    expect(ALLOWED_CLASSES).not.toContain(classOf(name));
  });
});

describe('choix de la classe', () => {
  it('prend la meilleure classe autorisée sans gonfler sa probabilité', () => {
    // Model probabilities: 0.6, 0.3 and 0.1.
    const logits = [Math.log(0.6), Math.log(0.3), Math.log(0.1)];

    const { index, score } = bestClass(logits, [1, 2]);

    expect(index).toBe(1);
    expect(score).toBeCloseTo(0.3);
  });

  it('donne la probabilité du modèle quand sa première classe est autorisée', () => {
    const { index, score } = bestClass([Math.log(0.2), Math.log(0.8)], [0, 1]);

    expect(index).toBe(1);
    expect(score).toBeCloseTo(0.8);
  });
});
