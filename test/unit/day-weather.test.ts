import { describe, expect, it } from 'vitest';
import { birdMarks, smoothCurve, visitTemperatures } from '../../shared/utils/day-weather';

describe('the temperature curve', () => {
  const points = [
    { x: 0, y: 10 },
    { x: 10, y: 30 },
    { x: 20, y: 20 },
  ];

  it('goes through its points, and stays level beyond them', () => {
    const { path, at } = smoothCurve(points);
    expect(path).toMatch(/^M0 10C.* 10 30C.* 20 20$/);
    expect(points.map(({ x }) => at(x))).toEqual([10, 30, 20]);
    expect([at(-5), at(25)]).toEqual([10, 20]);
    expect(at(5)).toBeGreaterThan(10);
  });

  it('holds without a point', () => {
    expect(smoothCurve([])).toMatchObject({ path: '' });
    expect(smoothCurve([]).at(3)).toBe(0);
  });
});

it('gathers the birds too close to stand side by side', () => {
  const visit = (minutes: number, id: number | null, coverId: string | null = null) => ({
    startedAt: new Date(Date.UTC(2026, 11, 9, 9, minutes)).toISOString(),
    coverId,
    species: id === null ? [] : [{ id, name: `s${id}`, birds: 1, score: 0.9, coverId: `c${id}` }],
  });
  const marks = birdMarks([visit(40, null, 'unknown'), visit(0, 1), visit(10, 2), visit(20, 2)], 30 * 60_000);
  expect(marks.map(({ visits, coverId }) => [visits, coverId])).toEqual([
    [3, 'c2'],
    [1, 'unknown'],
  ]);
  expect(marks[0]!.at.getUTCMinutes()).toBe(0);
  expect(marks[0]!.species.map(({ id }) => id)).toEqual([2, 1]);
});

it('reads how warm it was when the birds came', () => {
  const time = (hour: number) => new Date(Date.UTC(2026, 11, 9, hour));
  const hours = [1, 2, 4, 3].map((temperature, index) => ({ at: time(8 + index), temperature }));
  const visits = [9, 10].map(hour => ({ startedAt: time(hour).toISOString() }));
  expect(visitTemperatures(visits, hours)).toEqual([2, 4]);
  expect(visitTemperatures([], hours)).toBeNull();
  expect(visitTemperatures(visits, [])).toBeNull();
});
