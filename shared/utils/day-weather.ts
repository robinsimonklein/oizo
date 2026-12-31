import { speciesOfVisits, type SpeciesOfDay } from './day';
import type { Visit } from './visit';

// The temperature of a day as a curve, and its birds along it (the weather page).

export type Point = { x: number; y: number };

/**
 * A smooth curve through points, from left to right: its SVG path, and its height at any `x`. Each point's slope is that
 * between its neighbors, so the curve goes through them without a corner.
 */
export const smoothCurve = (points: Point[]) => {
  const slopes = points.map((_, index) => {
    const before = points[Math.max(0, index - 1)]!;
    const after = points[Math.min(points.length - 1, index + 1)]!;
    return after.x === before.x ? 0 : (after.y - before.y) / (after.x - before.x);
  });
  const round = (value: number) => Math.round(value * 10) / 10;

  const path = points
    .map(({ x, y }, index) => {
      if (!index) return `M${round(x)} ${round(y)}`;
      const from = points[index - 1]!;
      const third = (x - from.x) / 3;
      const controls = [from.x + third, from.y + third * slopes[index - 1]!, x - third, y - third * slopes[index]!];
      return `C${[...controls, x, y].map(round).join(' ')}`;
    })
    .join('');

  const at = (x: number) => {
    if (!points.length) return 0;
    const next = points.findIndex(point => point.x >= x);
    if (next === 0) return points[0]!.y;
    if (next < 0) return points.at(-1)!.y;
    const [from, to] = [points[next - 1]!, points[next]!];
    const width = to.x - from.x;
    const t = (x - from.x) / width;
    // The same cubic as the path's: its control points are a third of the way, so `x` moves evenly along it.
    return (
      (2 * t ** 3 - 3 * t ** 2 + 1) * from.y +
      (t ** 3 - 2 * t ** 2 + t) * width * slopes[next - 1]! +
      (3 * t ** 2 - 2 * t ** 3) * to.y +
      (t ** 3 - t ** 2) * width * slopes[next]!
    );
  };
  return { path, at };
};

export type BirdMark = {
  /** When the first of its visits began. */
  at: Date;
  visits: number;
  /** Their species, the most seen first. */
  species: SpeciesOfDay[];
  coverId: string | null;
};

/** The visits of a day to place on its curve, those less than `gap` milliseconds after a mark's first one sharing it. */
export const birdMarks = (visits: Pick<Visit, 'startedAt' | 'species' | 'coverId'>[], gap: number): BirdMark[] => {
  const groups: (typeof visits)[] = [];
  for (const visit of visits.toSorted((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
    const group = groups.at(-1);
    if (group && Date.parse(visit.startedAt) - Date.parse(group[0]!.startedAt) < gap) group.push(visit);
    else groups.push([visit]);
  }
  return groups.map(group => {
    const species = speciesOfVisits(group);
    return {
      at: new Date(group[0]!.startedAt),
      visits: group.length,
      species,
      coverId: species[0]?.coverId ?? group.find(({ coverId }) => coverId)?.coverId ?? null,
    };
  });
};

/** The lowest and highest temperatures of a day's curve at the times its visits began, null without an hour to read. */
export const visitTemperatures = (
  visits: Pick<Visit, 'startedAt'>[],
  hours: { at: Date; temperature: number }[],
): [number, number] | null => {
  if (!visits.length || !hours.length) return null;
  const { at } = smoothCurve(hours.map(hour => ({ x: hour.at.getTime(), y: hour.temperature })));
  const temperatures = visits.map(({ startedAt }) => at(Date.parse(startedAt)));
  return [Math.min(...temperatures), Math.max(...temperatures)];
};
