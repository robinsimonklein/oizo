import { describe, expect, it } from 'vitest';
import { formatDuration, formatTime } from '../../shared/utils/format';
import {
  awaitsIdentification,
  maxSimultaneous,
  needsReview,
  packLanes,
  speciesLabel,
  VIDEO_TAIL,
  videoInstant,
  videoLength,
  videoPosition,
  videoStart,
  visitSpeciesLabel,
} from '../../shared/utils/visit';
import { translator } from '../../server/utils/i18n';
import { at, plain } from '../helpers';

const present = (from: number, to: number | null) => ({ startedAt: at(from), endedAt: to === null ? null : at(to) });

describe('effectif', () => {
  it('compte les oiseaux présents en même temps, pas leur total', () => {
    expect(maxSimultaneous([present(0, 10), present(5, 15), present(20, 30)])).toBe(2);
  });

  it('ne compte pas ensemble un départ et une arrivée au même instant', () => {
    expect(maxSimultaneous([present(0, 10), present(10, 20)])).toBe(1);
  });

  it('compte une détection en cours', () => {
    expect(maxSimultaneous([present(0, null), present(100, 110)])).toBe(2);
  });

  it('counts a bird seen on a single frame', () => {
    expect(maxSimultaneous([present(5, 5)])).toBe(1);
    expect(maxSimultaneous([present(0, 10), present(5, 5)])).toBe(2);
    expect(maxSimultaneous([present(0, 5), present(5, 5)])).toBe(1);
  });
});

describe('species of a visit', () => {
  const t = translator('en');
  const list = (items: string[]) => new Intl.ListFormat('en').format(items);

  it('names every species, with their headcount', () => {
    const species = [
      { name: 'Blue tit', birds: 2 },
      { name: 'Great tit', birds: 1 },
      { name: null, birds: 1 },
    ];
    expect(visitSpeciesLabel(t, list, { species, identifying: false })).toBe(
      'Blue tit ×2, Great tit, and Unknown species',
    );
  });

  it('says when nothing is named yet', () => {
    expect(visitSpeciesLabel(t, list, { species: [], identifying: true })).toBe('Identification in progress…');
    expect(visitSpeciesLabel(t, list, { species: [], identifying: false })).toBe('Unknown species');
  });
});

describe('position dans la vidéo', () => {
  const start = 100_000;
  // The video starts 5 s before the visit.
  const from = start - 5_000;

  it('starts the pre-roll before the visit', () => {
    expect(videoStart({ startedAt: new Date(start).toISOString(), preRoll: 5 })).toBe(from);
  });

  it('saute ce qui n’a pas été enregistré', () => {
    const recordings = [
      { start: from, end: from + 10_000 },
      { start: from + 60_000, end: from + 70_000 },
    ];

    expect(videoPosition(recordings, from, from + 65_000)).toBe(15);
  });

  it('expects the recordings up to the end and its tail', () => {
    const recordings = [
      { start: from - 4_000, end: from + 10_000 },
      { start: from + 60_000, end: from + 80_000 },
    ];

    // A visit from `start` to 70 s later: 10 s, then the second recording up to 5 + 70 s + the tail.
    expect(videoLength(recordings, from, start + 70_000)).toBe(10 + (5 + 70 - 60) + VIDEO_TAIL);
  });

  it('suit l’horloge sans liste d’enregistrements', () => {
    expect(videoPosition([], from, start + 5_000)).toBe(5 + 5);
  });

  it('retrouve l’instant d’une position, par-dessus ce qui n’a pas été enregistré', () => {
    const recordings = [
      { start: from - 4_000, end: from + 10_000 },
      { start: from + 60_000, end: from + 70_000 },
    ];

    expect(videoInstant(recordings, from, 4)).toBe(from + 4_000);
    expect(videoInstant(recordings, from, 15)).toBe(from + 65_000);
    expect(videoPosition(recordings, from, videoInstant(recordings, from, 15))).toBe(15);
    // Past the last recording, and without any, the clock goes on.
    expect(videoInstant(recordings, from, 25)).toBe(from + 75_000);
    expect(videoInstant([], from, 5)).toBe(from + 5_000);
  });
});

describe('à vérifier', () => {
  it.each([
    [0.69, true],
    [0.7, false],
    [null, false],
  ])('score %s', (speciesScore, expected) => {
    expect(needsReview({ speciesScore }, 0.7)).toBe(expected);
  });
});

describe('formats', () => {
  it('écrit les durées en secondes puis en minutes', () => {
    expect(plain(formatDuration('fr', at(0), at(25)))).toBe('25 s');
    expect(plain(formatDuration('fr', at(0), at(70)))).toBe('1 min 10 s');
    expect(plain(formatDuration('fr', at(0), at(120)))).toBe('2 min');
  });

  it('suit la langue', () => {
    expect(plain(formatDuration('en', at(0), at(25)))).toBe('25 secs');
    expect(plain(formatDuration('en', at(0), at(70)))).toBe('1 min 10 secs');
  });

  it('écrit les heures sur 24 h, à l’heure du fuseau', () => {
    expect(formatTime('fr', at(0).toISOString())).toBe('11:00');
    expect(formatTime('en', at(0).toISOString())).toBe('11:00');
    expect(formatTime('fr', at(0.5), true)).toBe('11:00:00');
  });
});

describe('identification en attente', () => {
  const detection = { identifiedAt: null, endedAt: new Date(), hasSnapshot: true, identificationAttempts: 0 };

  it('attend tant que la détection a une image et n’est pas traitée', () => {
    expect(awaitsIdentification(detection, 3)).toBe(true);
    expect(awaitsIdentification({ ...detection, endedAt: null, hasSnapshot: false }, 3)).toBe(true);
  });

  it('n’attend plus une fois traitée, sans image ou après trop d’échecs', () => {
    expect(awaitsIdentification({ ...detection, identifiedAt: new Date() }, 3)).toBe(false);
    expect(awaitsIdentification({ ...detection, hasSnapshot: false }, 3)).toBe(false);
    expect(awaitsIdentification({ ...detection, identificationAttempts: 3 }, 3)).toBe(false);
  });

  it('nomme l’espèce, sinon dit où en est l’identification', () => {
    const t = translator('fr');
    expect(speciesLabel(t, { species: 'Pie bavarde', identifying: true })).toBe('Pie bavarde');
    expect(speciesLabel(t, { species: null, identifying: true })).toBe('Identification en cours…');
    expect(speciesLabel(t, { species: null, identifying: false })).toBe('Espèce inconnue');
    expect(speciesLabel(translator('en'), { species: null, identifying: false })).toBe('Unknown species');
  });
});

describe('packLanes', () => {
  it('keeps birds that follow each other on one lane', () => {
    expect(
      packLanes([
        { start: 0, end: 10 },
        { start: 10, end: 20 },
        { start: 25, end: 30 },
      ]),
    ).toEqual([0, 0, 0]);
  });

  it('puts birds there at the same time one under the other, whatever the order given', () => {
    expect(
      packLanes([
        { start: 12, end: 20 },
        { start: 0, end: 15 },
        { start: 5, end: 8 },
        { start: 16, end: 18 },
      ]),
    ).toEqual([1, 0, 1, 0]);
  });
});
