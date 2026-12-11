import { describe, expect, it } from 'vitest';
import { endOf, groupSightings, isSure, MAX_OPEN, presencesOf } from '../../server/utils/grouping';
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
    const sightings = [sighting('a', 0, 10, 1, 0.9), sighting('b', 100, 110, 1, 0.9)];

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
    expect(group([sighting('a', 0, 10, 1, 0.9), sighting('b', 71, 80, 1, 0.9)])).toEqual(['a', 'b']);
  });

  it('measure the absence from the last time Frigate saw the bird', () => {
    // Frigate ended `a` at 10 s, but saw the bird last at 4 s: 66 s of absence before `b`.
    expect(group([sighting('a', 0, 10, 1, 0.9, 4), sighting('b', 70, 80, 1, 0.9)])).toEqual(['a', 'b']);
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
