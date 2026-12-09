import { describe, expect, it } from 'vitest';
import species from '../../server/database/species.json';
import { ALL_CLASSES, bestClass } from '../../server/utils/prediction';
import { classOf } from '../helpers';

describe('classes du modèle', () => {
  it('liste toutes les classes, “Unknown” comprise', () => {
    expect(ALL_CLASSES).toHaveLength(species.length);
    expect(ALL_CLASSES).toContain(species.findIndex(label => label.en === 'Unknown'));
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
