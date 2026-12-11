// What a visit is: a moment of activity on a site, whatever the species, that ends when no bird has been seen for a
// while. Its species are computed from its detections. No database access, so it can be verified on its own.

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

/** Splits detections into visits: they follow each other as long as no bird has been missing for longer than `gap`. */
export const groupSightings = <T extends Sighting>(sightings: T[], gap = VISIT_GAP): T[][] => {
  const groups: { end: number; sightings: T[] }[] = [];
  for (const sighting of [...sightings].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const last = groups.at(-1);
    if (last && sighting.startedAt.getTime() - last.end <= gap) {
      last.sightings.push(sighting);
      last.end = Math.max(last.end, endOf(sighting));
    } else {
      groups.push({ end: endOf(sighting), sightings: [sighting] });
    }
  }
  return groups.map(group => group.sightings);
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
