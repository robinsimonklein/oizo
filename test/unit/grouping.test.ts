import { describe, expect, it } from 'vitest';
import {
  absencesOf,
  AUTOMATIC_GAP_MAX,
  AUTOMATIC_GAP_MIN,
  automaticGap,
  endOf,
  groupSightings,
  isSure,
  MAX_OPEN,
  presencesOf,
  reachOf,
} from '../../server/utils/grouping';
import { at } from '../helpers';

const SURE = 0.7;

const sighting = (
  id: string,
  from: number,
  to: number | null,
  speciesId: number | null = null,
  score: number | null = null,
  lastSeen: number | null = null,
) => ({
  id,
  startedAt: at(from),
  endedAt: to === null ? null : at(to),
  lastSeenAt: lastSeen === null ? null : at(lastSeen),
  speciesId,
  speciesScore: score,
});

// "ab": detections a and b form a visit.
const group = (sightings: ReturnType<typeof sighting>[], gap?: number) =>
  groupSightings(sightings, gap).map(items =>
    items
      .map(item => item.id)
      .sort()
      .join(''),
  );

describe('visits', () => {
  it('follow the gap set between two birds', () => {
    const sightings = [sighting('a', 0, 10, 1, 0.9), sighting('b', 100, 110, 2, 0.9)];

    expect(group(sightings)).toEqual(['a', 'b']);
    expect(group(sightings, 120_000)).toEqual(['ab']);
  });

  it('gather every species present at the same time', () => {
    expect(group([sighting('a', 0, 30, 1, 0.9), sighting('b', 10, 40, 2, 0.5), sighting('c', 20, 25)])).toEqual([
      'abc',
    ]);
  });

  it('go on after an absence of a minute at most, whatever the species', () => {
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 70, 80, 2, 0.9)])).toEqual(['ab']);
  });

  it('open a new visit beyond a minute', () => {
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 71, 80, 2, 0.9)])).toEqual(['a', 'b']);
  });

  it('measure the absence from the last time Frigate saw the bird', () => {
    // Frigate ended `a` at 10 s, but saw the bird last at 4 s: 66 s of absence before `b`.
    expect(group([sighting('a', 0, 10, 1, 0.9, 4), sighting('b', 70, 80, 2, 0.9)])).toEqual(['a', 'b']);
  });

  it('wait longer for a bird of the species that left last', () => {
    // 100 s without any bird: within twice the gap, for a great tit coming back after a great tit.
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 110, 120, 1, 0.9)])).toEqual(['ab']);
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 131, 140, 1, 0.9)])).toEqual(['a', 'b']);
  });

  it('only for the species that left last, not one seen earlier in the visit', () => {
    // The great tit left at 20 s, the robin stayed until 30 s: a great tit at 120 s is 90 s after the robin.
    const sightings = [sighting('a', 0, 20, 1, 0.9), sighting('b', 5, 30, 2, 0.9), sighting('c', 120, 125, 1, 0.9)];
    expect(group(sightings)).toEqual(['ab', 'c']);
    // The robin coming back is welcome.
    expect(group([...sightings.slice(0, 2), sighting('c', 120, 125, 2, 0.9)])).toEqual(['abc']);
  });

  it('not for birds without a species', () => {
    expect(group([sighting('a', 0, 10), sighting('b', 100, 110)])).toEqual(['a', 'b']);
  });

  it('reach no further than the longest allowed absence', () => {
    expect(reachOf(60_000)).toBe(120_000);
    expect(reachOf(60_000, 0.5)).toBe(60_000);
  });

  it('stay open while a bird is being tracked', () => {
    expect(group([sighting('a', 0, null), sighting('b', 3000, 3010)])).toEqual(['ab']);
  });
});

describe('species of a visit', () => {
  it('count the birds of each species seen together, the most seen first', () => {
    const list = [
      sighting('a', 0, 30, 1, 0.9),
      sighting('b', 10, 40, 1, 0.6),
      sighting('c', 50, 60, 1, 0.8),
      sighting('d', 5, 20, 2, 0.5),
      sighting('e', 30, 35),
    ];

    expect(presencesOf(list)).toEqual([
      { speciesId: 1, birds: 2, detections: 3, score: 0.9, reviewed: false },
      { speciesId: 2, birds: 1, detections: 1, score: 0.5, reviewed: false },
    ]);
  });

  it('do not count twice a bird Frigate tracked again after it left', () => {
    // Frigate ended `a` at 14 s, after `b` started at 12 s: the bird left at 10 s.
    expect(presencesOf([sighting('a', 0, 14, 1, 0.9, 10), sighting('b', 12, 20, 1, 0.9)])[0]?.birds).toBe(1);
  });

  it('are certain when the model was sure once, or someone set them by hand', () => {
    expect(isSure({ score: 0.75, reviewed: false }, SURE)).toBe(true);
    expect(isSure({ score: 0.5, reviewed: false }, SURE)).toBe(false);
    expect(isSure({ score: null, reviewed: true }, SURE)).toBe(true);
    expect(presencesOf([{ ...sighting('a', 0, 1, 1, null), reviewedAt: at(5) }])[0]?.reviewed).toBe(true);
  });
});

describe('end of a detection', () => {
  it('bounds a detection whose end never came', () => {
    expect(endOf(sighting('a', 0, null), at(10 * 3600).getTime())).toBe(at(0).getTime() + MAX_OPEN);
  });

  it('is the last time Frigate saw the bird, when known', () => {
    expect(endOf(sighting('a', 0, 10, null, null, 6))).toBe(at(6).getTime());
  });
});

describe('automatic gap', () => {
  // Absences in seconds, as ms: a few seconds within visits, many minutes between them.
  const seconds = (values: number[]) => values.map(value => value * 1000);
  const within = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20];
  const between = [180, 300, 600, 900, 1200, 1800, 2400, 3600, 7200, 14_400];
  const repeat = (values: number[], times: number) => Array.from({ length: times }, () => values).flat();

  it('falls in the valley between short and long absences', () => {
    const result = automaticGap(seconds([...repeat(within, 4), ...repeat(between, 2)]));

    expect(result?.gap).toBeGreaterThan(20_000);
    expect(result?.gap).toBeLessThan(180_000);
    expect(result?.depth).toBeLessThan(0.2);
    expect((result!.gap / 1000) % 1).toBe(0);
  });

  it('needs enough absences', () => {
    expect(automaticGap(seconds([...within, ...between]))).toBeNull();
  });

  it('needs a valley: absences spread evenly, or around a single value, give none', () => {
    const even = Array.from({ length: 80 }, (_, index) => 1000 * 1.1 ** index);
    expect(automaticGap(even)).toBeNull();
    // Around a minute, the sum of two even spreads: a single peak.
    const single = Array.from(
      { length: 80 },
      (_, index) => 60_000 * Math.exp(2 * (index / 80 + ((index * 37) % 80) / 80 - 1)),
    );
    expect(automaticGap(single)).toBeNull();
  });

  it('stays within sane bounds', () => {
    // Pauses of a fraction of a second against a few seconds: the valley is far below anything sensible.
    const tight = automaticGap([...repeat([100, 200, 300], 15), ...repeat([3000, 4000, 5000], 15)]);
    expect(tight?.gap).toBe(AUTOMATIC_GAP_MIN);
    // Hours against days.
    const loose = automaticGap(seconds([...repeat([3600, 5400, 7200], 15), ...repeat([86_400, 172_800], 15)]));
    expect(loose?.gap).toBe(AUTOMATIC_GAP_MAX);
  });

  it('is measured between the end of the latest presence and the next arrival', () => {
    const sightings = [
      sighting('a', 0, 30, null, null, 20),
      // Overlaps `a`: no absence.
      sighting('b', 10, 15),
      sighting('c', 50, 60),
      sighting('d', 200, 210),
    ];
    expect(absencesOf(sightings)).toEqual([30_000, 140_000]);
  });
});
