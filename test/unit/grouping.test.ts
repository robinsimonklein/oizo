import { describe, expect, it } from 'vitest';
import { endOf, groupSightings, MAX_OPEN, speciesOf } from '../../server/utils/grouping';
import { at } from '../helpers';

const SURE = 0.7;

const sighting = (
  id: string,
  from: number,
  to: number | null,
  speciesId: number | null = null,
  score: number | null = null,
  alternatives: { speciesId: number; score: number }[] | null = null,
) => ({ id, startedAt: at(from), endedAt: to === null ? null : at(to), speciesId, speciesScore: score, alternatives });

// "ab:1": detections a and b form a visit of species 1.
const group = (sightings: ReturnType<typeof sighting>[]) =>
  groupSightings(sightings, SURE)
    .map(
      items =>
        `${items
          .map(item => item.id)
          .sort()
          .join('')}:${speciesOf(items, SURE).speciesId}`,
    )
    .sort();

describe('regroupement en visites', () => {
  it('suit l’écart réglé entre deux passages', () => {
    const sightings = [sighting('a', 0, 10, 1, 0.9), sighting('b', 100, 110, 1, 0.9)];

    expect(groupSightings(sightings, SURE)).toHaveLength(2);
    expect(groupSightings(sightings, SURE, 120_000)).toHaveLength(1);
  });

  it('sépare deux espèces présentes en même temps', () => {
    expect(group([sighting('a', 0, 30, 1, 0.9), sighting('b', 10, 40, 2, 0.9)])).toEqual(['a:1', 'b:2']);
  });

  it('rattache une identification hésitante à la visite de la même espèce', () => {
    const list = [sighting('a', 0, 10, 1, 0.9), sighting('b', 12, 20, 1, 0.5), sighting('c', 22, 30, 1, 0.8)];
    expect(group(list)).toEqual(['abc:1']);
  });

  it('met à part une identification hésitante d’une autre espèce', () => {
    const list = [sighting('a', 0, 10, 1, 0.9), sighting('b', 12, 20, 2, 0.5), sighting('c', 22, 30, 1, 0.8)];
    expect(group(list)).toEqual(['ac:1', 'b:2']);
  });

  it('prolonge la visite après une absence d’une minute au plus', () => {
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 70, 80, 1, 0.9)])).toEqual(['ab:1']);
  });

  it('ouvre une nouvelle visite au-delà d’une minute', () => {
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 71, 80, 1, 0.9)])).toEqual(['a:1', 'b:1']);
  });

  it('reprend la visite d’une espèce revenue après le passage d’une autre', () => {
    const list = [sighting('a', 0, 10, 1, 0.9), sighting('b', 15, 25, 2, 0.9), sighting('c', 30, 40, 1, 0.9)];
    expect(group(list)).toEqual(['ac:1', 'b:2']);
  });

  it('rattache une détection sans espèce à la visite voisine', () => {
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 20, 25)])).toEqual(['ab:1']);
  });

  it('n’étire pas une visite avec une longue détection sans espèce', () => {
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 5, 3600)])).toEqual(['a:1', 'b:null']);
  });

  it('rattache le même oiseau suivi à nouveau par Frigate, pris pour une autre espèce', () => {
    // Frigate lost the bird and tracked it again: the first detection ends a few seconds after the second starts.
    const list = [
      sighting('a', 0, 104, 2, 0.51, [
        { speciesId: 2, score: 0.51 },
        { speciesId: 1, score: 0.34 },
      ]),
      sighting('b', 100, 111, 1, 0.8),
    ];
    expect(group(list)).toEqual(['ab:1']);
  });

  it('garde à part un oiseau d’une autre espèce présent en même temps, même si le modèle hésitait', () => {
    const list = [
      sighting('a', 0, 30, 2, 0.55, [
        { speciesId: 2, score: 0.55 },
        { speciesId: 1, score: 0.3 },
      ]),
      sighting('b', 5, 30, 1, 0.9),
    ];
    expect(group(list)).toEqual(['a:2', 'b:1']);
  });

  it('ne rattache pas à une autre espèce que le modèle n’envisageait pas', () => {
    const list = [
      sighting('a', 0, 104, 2, 0.51, [
        { speciesId: 2, score: 0.51 },
        { speciesId: 3, score: 0.3 },
      ]),
      sighting('b', 100, 111, 1, 0.8),
    ];
    expect(group(list)).toEqual(['a:2', 'b:1']);
  });

  it('réunit les détections hésitantes quand aucune n’est sûre', () => {
    const list = [sighting('a', 0, 10, 3, 0.5), sighting('b', 15, 20, 4, 0.6), sighting('c', 22, 25, 3, 0.45)];
    expect(group(list)).toEqual(['abc:3']);
  });
});

describe('espèce d’une visite', () => {
  it('préfère une identification sûre à plusieurs hésitantes', () => {
    const list = [sighting('a', 0, 1, 1, 0.75), sighting('b', 2, 3, 2, 0.69), sighting('c', 4, 5, 2, 0.69)];
    expect(speciesOf(list, SURE)).toEqual({ speciesId: 1, speciesScore: 0.75 });
  });

  it('additionne les hésitations du modèle sur plusieurs images', () => {
    // One image leans towards species 1, the other clearly says 2, and the first one did not rule it out.
    const list = [
      sighting('a', 0, 1, 1, 0.55, [
        { speciesId: 1, score: 0.55 },
        { speciesId: 2, score: 0.4 },
      ]),
      sighting('b', 2, 3, 2, 0.5, [
        { speciesId: 2, score: 0.5 },
        { speciesId: 1, score: 0.1 },
      ]),
    ];
    expect(speciesOf(list, SURE)).toEqual({ speciesId: 2, speciesScore: 0.5 });
  });

  it('ne retient pas une espèce qu’aucune détection n’a nommée', () => {
    const list = [
      sighting('a', 0, 1, 1, 0.5, [
        { speciesId: 1, score: 0.5 },
        { speciesId: 3, score: 0.45 },
      ]),
      sighting('b', 2, 3, 1, 0.45, [
        { speciesId: 1, score: 0.45 },
        { speciesId: 3, score: 0.44 },
      ]),
    ];
    expect(speciesOf(list, SURE).speciesId).toBe(1);
  });

  it('reste vide sans identification', () => {
    expect(speciesOf([sighting('a', 0, 1)], SURE)).toEqual({ speciesId: null, speciesScore: null });
  });
});

describe('fin d’une détection', () => {
  it('borne une détection dont la fin n’est jamais arrivée', () => {
    expect(endOf(sighting('a', 0, null), at(10 * 3600).getTime())).toBe(at(0).getTime() + MAX_OPEN);
  });
});
