import { describe, expect, it } from 'vitest';
import type { TimelineVisit } from '../../shared/utils/visit';
import { VIDEO_TAIL } from '../../shared/utils/visit';
import { translator } from '../../server/utils/i18n';
import { SKY_ICON_BODIES } from '../../server/utils/sky-icons';
import {
  clockParts,
  overlayPresent,
  overlayRows,
  overlayWeather,
  presenceParts,
} from '../../server/utils/video-overlay';

const START = Date.UTC(2026, 11, 13, 8, 15, 0);
// The video starts this long before the visit (Frigate's `pre_capture` when it was cut).
const PRE_ROLL = 5;
const iso = (seconds: number) => new Date(START + seconds * 1000).toISOString();

const species = (id: number | null, name: string | null) => ({
  id,
  name,
  scientificName: null,
  birds: 1,
  detections: 1,
  score: id ? 0.9 : null,
  sure: !!id,
  reviewed: false,
  toReview: !id,
  coverId: null,
  coverBox: null,
  rarity: null,
});
const detection = (id: string, speciesId: number | null, from: number, to: number, lastSeen?: number) => ({
  id,
  startedAt: iso(from),
  endedAt: iso(to),
  lastSeenAt: lastSeen === undefined ? null : iso(lastSeen),
  videoShift: 0,
  species: null,
  speciesScore: speciesId ? 0.9 : null,
  speciesId,
  identifying: false,
  hasSnapshot: false,
  reviewed: false,
});

const visit = {
  startedAt: iso(0),
  endedAt: iso(20),
  identifying: false,
  species: [species(1, 'Blue tit'), species(2, 'Robin'), species(null, null)],
  detections: [
    detection('a', 1, 0, 8),
    detection('b', 1, 4, 12, 10),
    detection('c', 2, 9, 14),
    detection('d', null, 16, 20),
  ],
  recordings: [],
  preRoll: PRE_ROLL,
} as unknown as TimelineVisit;

// The video: the pre-roll before the visit, 3 s that Frigate added to start on a key frame, and the tail after it.
const LEAD = 3;
const TOTAL = LEAD + PRE_ROLL + 20 + VIDEO_TAIL;
const at = (seconds: number) => LEAD + PRE_ROLL + seconds;

describe('overlay de la vidéo exportée', () => {
  const rows = overlayRows(visit, TOTAL, LEAD, translator('en'));

  it('place les oiseaux de chaque espèce dans la vidéo, jusqu’au moment où ils ont été vus', () => {
    expect(rows.map(row => row.label)).toEqual(['Blue tit', 'Robin', 'Unknown species']);
    expect(rows[0]!.spans).toEqual([
      { start: at(0), end: at(8) },
      { start: at(4), end: at(10) },
    ]);
    expect(new Set(rows.map(row => row.color)).size).toBe(3);
  });

  it('nomme les espèces à l’image, avec le nombre de leurs oiseaux', () => {
    const names = (seconds: number) => overlayPresent(rows, seconds).map(row => `${row.label} ${row.count}`);
    expect(names(at(-1))).toEqual([]);
    expect(names(at(5))).toEqual(['Blue tit 2']);
    expect(names(at(9.5))).toEqual(['Blue tit 1', 'Robin 1']);
    expect(names(at(15))).toEqual([]);
    expect(names(at(17))).toEqual(['Unknown species 1']);
  });

  it('coupe la vidéo là où les espèces à l’image changent', () => {
    const parts = presenceParts(rows, TOTAL);
    expect(parts.reduce((sum, part) => sum + part.duration, 0)).toBeCloseTo(TOTAL);
    expect(parts.map(part => part.present.map(row => `${row.label} ${row.count}`).join('+'))).toEqual([
      '',
      'Blue tit 1',
      'Blue tit 2',
      'Blue tit 1',
      'Blue tit 1+Robin 1',
      'Robin 1',
      '',
      'Unknown species 1',
      '',
    ]);
    expect(parts[0]!.duration).toBeCloseTo(at(0));
  });

  it('fait avancer l’horloge d’une seconde à la fois, par-dessus ce qui n’a pas été enregistré', () => {
    const clock = clockParts(visit, TOTAL, LEAD);
    expect(clock).toHaveLength(TOTAL);
    expect(clock[0]!.at).toBe(START - (LEAD + PRE_ROLL) * 1000);
    expect(clock.reduce((sum, part) => sum + part.duration, 0)).toBeCloseTo(TOTAL);

    const from = START - PRE_ROLL * 1000;
    const recordings = [
      { start: from, end: from + 5_000 },
      { start: from + 60_000, end: from + 70_000 },
    ];
    const jumping = clockParts({ startedAt: visit.startedAt, recordings, preRoll: PRE_ROLL }, 15, 0);
    const seconds = jumping.map(part => (part.at - from) / 1000);
    expect(seconds).toEqual([0, 1, 2, 3, 4, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69]);
  });

  it('dit la météo du début de la visite : le ciel en icône et la température', () => {
    const t = translator('en');
    expect(overlayWeather({ temperature: 7.4, weatherCode: 61 }, false, 'en', t)).toEqual({
      icon: 'cloud-rain',
      label: '7°C',
    });
    // By night, a sky drawn with a sun is drawn with a moon; the others stay.
    expect(overlayWeather({ temperature: -2, weatherCode: 0 }, true, 'fr', t)?.icon).toBe('moon');
    expect(overlayWeather({ temperature: -2, weatherCode: 2 }, true, 'fr', t)?.icon).toBe('cloud-moon');
    expect(overlayWeather({ temperature: -2, weatherCode: 3 }, true, 'fr', t)?.icon).toBe('cloud');
    // Without a temperature, the sky in words; without a sky, the temperature alone; without either, no pill.
    expect(overlayWeather({ temperature: null, weatherCode: 71 }, false, 'en', t)).toEqual({
      icon: 'cloud-snow',
      label: t('weather.sky.snow'),
    });
    expect(overlayWeather({ temperature: 12, weatherCode: null }, false, 'en', t)?.icon).toBeNull();
    expect(overlayWeather({ temperature: null, weatherCode: null }, false, 'en', t)).toBeNull();
    expect(overlayWeather(null, false, 'en', t)).toBeNull();
  });

  it('a le dessin de chaque ciel', () => {
    for (const code of [0, 1, 3, 45, 51, 61, 71, 95]) {
      for (const night of [false, true]) {
        const icon = overlayWeather({ temperature: 5, weatherCode: code }, night, 'en', translator('en'))!.icon!;
        expect(SKY_ICON_BODIES[icon], icon).toBeTruthy();
      }
    }
  });
});
