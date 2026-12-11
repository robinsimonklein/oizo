import { describe, expect, it } from 'vitest';
import { formatDuration, formatTime } from '../../shared/utils/format';
import {
  awaitsIdentification,
  maxSimultaneous,
  needsReview,
  speciesLabel,
  VIDEO_PADDING,
  videoLength,
  videoPosition,
  visitBirds,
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
});

describe('effectif d’une visite', () => {
  const of = (speciesId: number | null, from: number, to: number) => ({ ...present(from, to), speciesId });

  it('ne compte que les oiseaux de son espèce', () => {
    // Two blue tits, and an unidentified bird at the same time.
    const detections = [of(1, 0, 10), of(1, 5, 15), of(null, 5, 15), of(2, 6, 12)];
    expect(visitBirds({ speciesId: 1, detections })).toBe(2);
  });

  it('compte tout le monde sans espèce, ou sans détection de son espèce', () => {
    const detections = [of(null, 0, 10), of(null, 5, 15)];
    expect(visitBirds({ speciesId: null, detections })).toBe(2);
    expect(visitBirds({ speciesId: 3, detections })).toBe(2);
  });
});

describe('position dans la vidéo', () => {
  const start = 100_000;

  it('saute ce qui n’a pas été enregistré', () => {
    const from = start - VIDEO_PADDING * 1000;
    const recordings = [
      { start: from, end: from + 10_000 },
      { start: from + 60_000, end: from + 70_000 },
    ];

    expect(videoPosition(recordings, start, from + 65_000)).toBe(15);
  });

  it('expects the recordings up to the padded end', () => {
    const from = start - VIDEO_PADDING * 1000;
    const recordings = [
      { start: from - 4_000, end: from + 10_000 },
      { start: from + 60_000, end: from + 80_000 },
    ];

    // A visit from `start` to 70 s later: 10 s, then 70 + padding - 60 s of the second recording.
    expect(videoLength(recordings, start, start + 70_000)).toBe(10 + 10 + 2 * VIDEO_PADDING);
  });

  it('suit l’horloge sans liste d’enregistrements', () => {
    expect(videoPosition([], start, start + 5_000)).toBe(5 + VIDEO_PADDING);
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
