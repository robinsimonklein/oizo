// What a visit is: a moment of activity on a site, whatever the species, that ends when no bird has been seen for a
// while. Its species are computed from its detections. No database access, so it can be verified on its own.

import { SAME_SPECIES_FACTOR } from '../../shared/utils/grouping';
import { maxSimultaneous } from '../../shared/utils/visit';

/** Beyond this absence of any bird (adjustable), a returning bird opens a new visit. */
export const VISIT_GAP = 60_000;
/** A detection left open for longer has probably lost its end message. */
export const MAX_OPEN = 60 * 60_000;

export type Sighting = {
  startedAt: Date;
  endedAt: Date | null;
  /** The last time Frigate actually detected the bird: it only ends a detection several frames later. */
  lastSeenAt?: Date | null;
  speciesId: number | null;
  speciesScore: number | null;
  /** Species set by hand. */
  reviewedAt?: Date | null;
};

/** When a detection's bird left: the last time Frigate saw it, its end otherwise, bounded while it is open. */
export const endOf = ({ startedAt, endedAt, lastSeenAt }: Sighting, now = Date.now()) => {
  if (endedAt) return (lastSeenAt ?? endedAt).getTime();
  return Math.max(startedAt.getTime(), Math.min(now, startedAt.getTime() + MAX_OPEN));
};

/**
 * Splits detections into visits: they follow each other as long as no bird has been missing for longer than `gap`.
 * When the bird coming back is of the species that left last, the absence may last `sameSpecies` times longer.
 */
export const groupSightings = <T extends Sighting>(
  sightings: T[],
  gap = VISIT_GAP,
  sameSpecies = SAME_SPECIES_FACTOR,
): T[][] => {
  const groups: { end: number; leaving: number | null; sightings: T[] }[] = [];
  for (const sighting of [...sightings].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const last = groups.at(-1);
    const end = endOf(sighting);
    const allowed =
      last && sighting.speciesId !== null && sighting.speciesId === last.leaving ? gap * sameSpecies : gap;
    if (last && sighting.startedAt.getTime() - last.end <= allowed) {
      last.sightings.push(sighting);
      if (end >= last.end) [last.end, last.leaving] = [end, sighting.speciesId];
    } else {
      groups.push({ end, leaving: sighting.speciesId, sightings: [sighting] });
    }
  }
  return groups.map(group => group.sightings);
};

/** The longest absence that can still join two detections into one visit: nothing further apart is ever grouped. */
export const reachOf = (gap: number, sameSpecies = SAME_SPECIES_FACTOR) => gap * Math.max(1, sameSpecies);

/** Bounds of an automatic gap, in ms: outside them, a valley says more about the data than about the birds. */
export const AUTOMATIC_GAP_MIN = 20_000;
export const AUTOMATIC_GAP_MAX = 300_000;
/** Fewer absences than this, and no automatic gap is computed. */
export const AUTOMATIC_GAP_MIN_GAPS = 40;
/**
 * Nor when the valley is shallower than this: the density of absences there, against the lower of the two peaks
 * around it (0: empty valley, 1: no valley at all).
 */
export const AUTOMATIC_GAP_MAX_DEPTH = 0.7;
/** Smoothing of the density of absences, on their logarithm: half a doubling. */
const SMOOTHING = Math.LN2 / 2;

/** The absences between consecutive detections of one site, in ms: overlapping birds leave none. */
export const absencesOf = (sightings: Sighting[], now = Date.now()) => {
  const absences: number[] = [];
  let end = -Infinity;
  for (const sighting of [...sightings].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const absence = sighting.startedAt.getTime() - end;
    if (absence > 0 && Number.isFinite(absence)) absences.push(absence);
    end = Math.max(end, endOf(sighting, now));
  }
  return absences;
};

/**
 * The automatic gap of a site, from its absences: they form two groups, short ones within a visit (a bird hidden for
 * a moment, the next one landing) and long ones between visits. Otsu's method, on their logarithm, splits them; the
 * gap is the boundary, kept within sane bounds. `null` when there are too few absences, or when the density of
 * absences shows no real valley between the two groups (evenly spread absences split too, but without a valley).
 */
export const automaticGap = (absences: number[]) => {
  // Below half a second, an absence is Frigate tracking the same bird again: as short as it gets.
  const values = absences
    .filter(absence => absence > 0)
    .map(absence => Math.log(Math.max(absence, 500)))
    .sort((a, b) => a - b);
  const count = values.length;
  if (count < AUTOMATIC_GAP_MIN_GAPS) return null;

  // Otsu: the split that leaves the two groups furthest apart. Each group must hold a tenth of the absences at least.
  const total = values.reduce((sum, value) => sum + value, 0);
  const smallest = Math.max(2, Math.ceil(count / 10));
  let best = { between: 0, index: -1 };
  let below = 0;
  for (let index = 1; index < count; index++) {
    below += values[index - 1]!;
    if (index < smallest || count - index < smallest || values[index] === values[index - 1]) continue;
    const share = index / count;
    const between = share * (1 - share) * (below / index - (total - below) / (count - index)) ** 2;
    if (between > best.between) best = { between, index };
  }
  if (best.index < 0) return null;

  // Depth of the valley: the smoothed density at its lowest between the peaks of the two groups.
  const density = (at: number) =>
    values.reduce((sum, value) => sum + Math.exp(-(((at - value) / SMOOTHING) ** 2) / 2), 0);
  const step = SMOOTHING / 10;
  const peak = (from: number, to: number) => {
    let top = { at: from, density: density(from) };
    for (let at = from + step; at <= to; at += step) {
      const here = density(at);
      if (here > top.density) top = { at, density: here };
    }
    return top;
  };
  const low = peak(values[0]!, values[best.index - 1]!);
  const high = peak(values[best.index]!, values[count - 1]!);
  let valley = Infinity;
  for (let at = low.at; at <= high.at; at += step) valley = Math.min(valley, density(at));
  const depth = valley / Math.min(low.density, high.density);
  if (depth > AUTOMATIC_GAP_MAX_DEPTH) return null;

  const boundary = Math.exp((values[best.index - 1]! + values[best.index]!) / 2);
  return {
    gap: Math.round(Math.min(AUTOMATIC_GAP_MAX, Math.max(AUTOMATIC_GAP_MIN, boundary)) / 1000) * 1000,
    depth,
  };
};

export type SpeciesPresence = {
  speciesId: number;
  /** Birds of the species seen at the same time, at most. */
  birds: number;
  detections: number;
  /** The model's best confidence for the species among its detections. */
  score: number | null;
  /** Set by hand on at least one of its detections. */
  reviewed: boolean;
};

/** Whether a species is certain: set by hand, or the model was sure of it at least once. */
export const isSure = ({ score, reviewed }: Pick<SpeciesPresence, 'score' | 'reviewed'>, sureScore: number) =>
  reviewed || (score ?? 0) >= sureScore;

/** The species of a visit, the most seen first: each one with its detections. Detections without species are left out. */
export const presencesOf = (sightings: Sighting[]): SpeciesPresence[] => {
  const bySpecies = new Map<number, Sighting[]>();
  for (const sighting of sightings) {
    if (sighting.speciesId === null) continue;
    bySpecies.set(sighting.speciesId, [...(bySpecies.get(sighting.speciesId) ?? []), sighting]);
  }

  return [...bySpecies]
    .map(([speciesId, own]) => {
      const scores = own.flatMap(item => (item.speciesScore === null ? [] : [item.speciesScore]));
      return {
        speciesId,
        birds: maxSimultaneous(own.map(item => ({ startedAt: item.startedAt, endedAt: presenceEnd(item) }))),
        detections: own.length,
        score: scores.length ? Math.max(...scores) : null,
        reviewed: own.some(item => !!item.reviewedAt),
      };
    })
    .sort((a, b) => b.detections - a.detections || (b.score ?? 0) - (a.score ?? 0));
};

/** When a detection's bird left, empty while it is being tracked. */
export const presenceEnd = (sighting: Sighting) => (sighting.endedAt ? new Date(endOf(sighting)) : null);
