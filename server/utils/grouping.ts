// Rule for grouping detections into visits: same site, same species, less than a minute of absence.
// No database access, so it can be verified on its own.

/** Beyond this absence (adjustable), a returning bird opens a new visit. */
export const VISIT_GAP = 60_000;
/** A detection left open for longer has probably lost its end message. */
export const MAX_OPEN = 60 * 60_000;

export type Sighting = {
  startedAt: Date;
  endedAt: Date | null;
  speciesId: number | null;
  speciesScore: number | null;
  /** The model's best species for this bird, best first, with their probabilities. */
  alternatives?: { speciesId: number; score: number }[] | null;
};

/**
 * Frigate sometimes loses a bird and tracks it again as a new detection: the first one only ends a few seconds after
 * the second starts (Frigate waits before declaring it gone), and they follow each other.
 */
const SAME_BIRD_GAP = 10_000;
const SAME_BIRD_OVERLAP = 6_000;
/** Below this, the model did not really consider the other species for this bird. */
const SAME_BIRD_SCORE = 0.15;

const overlap = (a: Sighting, b: Sighting) =>
  Math.max(0, Math.min(endOf(a), endOf(b)) - Math.max(a.startedAt.getTime(), b.startedAt.getTime()));

/**
 * Whether a hesitant identification is most likely the same bird as detections of another species, tracked again by
 * Frigate: they follow each other with no more than Frigate's own overlap, and the model considered that species for
 * it. Two birds side by side overlap for longer: each keeps its own species.
 */
export const sameBird = (sighting: Sighting, others: Sighting[], speciesId: number, sureScore: number) => {
  if ((sighting.speciesScore ?? 0) >= sureScore || sighting.speciesId === speciesId || !others.length) return false;
  if (!sighting.alternatives?.some(item => item.speciesId === speciesId && item.score >= SAME_BIRD_SCORE)) return false;

  const start = sighting.startedAt.getTime();
  const end = endOf(sighting);
  const close = others.some(other => Math.max(other.startedAt.getTime() - end, start - endOf(other)) <= SAME_BIRD_GAP);
  return close && others.reduce((total, other) => total + overlap(sighting, other), 0) <= SAME_BIRD_OVERLAP;
};

export const endOf = ({ startedAt, endedAt }: Sighting, now = Date.now()) =>
  endedAt?.getTime() ?? Math.max(startedAt.getTime(), Math.min(now, startedAt.getTime() + MAX_OPEN));

type Group<T> = { speciesId: number | null; start: number; end: number; sightings: T[] };

// Gathers detections of the same species as long as the absence stays short.
const chain = <T extends Sighting>(sightings: T[], speciesId: number | null, gap: number) => {
  const groups: Group<T>[] = [];
  for (const sighting of [...sightings].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const start = sighting.startedAt.getTime();
    const last = groups.at(-1);
    if (last && start - last.end <= gap) {
      last.sightings.push(sighting);
      last.end = Math.max(last.end, endOf(sighting));
    } else {
      groups.push({ speciesId, start, end: endOf(sighting), sightings: [sighting] });
    }
  }
  return groups;
};

/**
 * Splits detections into visits. Only a sure species opens its own visit. A hesitant identification only joins the
 * visit of the suggested species: when several species mingle, it would otherwise inflate another one's visit. For lack
 * of better, the hesitant ones together form a separate visit, to review. A detection without species joins the visit
 * taking place at the same time. A hesitant identification that follows a visit of another species, which the model
 * considered for it, is the same bird tracked again by Frigate (see `sameBird`): it joins that visit.
 */
export const groupSightings = <T extends Sighting>(sightings: T[], sureScore: number, gap = VISIT_GAP): T[][] => {
  const isSure = (sighting: T) => sighting.speciesId !== null && (sighting.speciesScore ?? 0) >= sureScore;

  const sure = new Map<number, T[]>();
  for (const sighting of sightings.filter(isSure)) {
    sure.set(sighting.speciesId!, [...(sure.get(sighting.speciesId!) ?? []), sighting]);
  }
  const groups = [...sure].flatMap(([speciesId, list]) => chain(list, speciesId, gap));

  const alone: T[] = [];
  for (const sighting of sightings.filter(sighting => !isSure(sighting))) {
    const start = sighting.startedAt.getTime();
    const end = endOf(sighting);
    // Absence time between the detection and a visit, negative when they overlap.
    const distance = (group: Group<T>) => Math.max(group.start - end, start - group.end);
    // A long detection of another species (or without species) must not stretch a visit shorter than itself.
    const fits = (group: Group<T>) =>
      distance(group) <= gap &&
      (sighting.speciesId === null || group.speciesId === sighting.speciesId) &&
      (group.speciesId === sighting.speciesId ||
        end - start <= gap ||
        (start >= group.start - gap && end <= group.end + gap));
    // The same bird as a visit of another species, tracked again by Frigate: it joins it, whatever its length.
    const continues = (group: Group<T>) =>
      sighting.speciesId !== null &&
      group.speciesId !== null &&
      sameBird(sighting, group.sightings, group.speciesId, sureScore);
    const host = groups
      .filter(group => fits(group) || continues(group))
      .sort(
        (a, b) =>
          Number(b.speciesId === sighting.speciesId) - Number(a.speciesId === sighting.speciesId) ||
          distance(a) - distance(b),
      )[0];

    if (host) host.sightings.push(sighting);
    else alone.push(sighting);
  }

  return [...groups, ...chain(alone, null, gap)].map(group => group.sightings);
};

/**
 * A visit's species: among the sure identifications if there are any, the one with the most accumulated confidence.
 * Without one, the hesitant ones add up the probabilities the model gave each species for each bird (its best guesses),
 * among the species they were named: several images that hesitate between the same two species settle it better than
 * the best of them alone. The score is the best one a detection named that species with.
 */
export const speciesOf = (sightings: Sighting[], sureScore: number) => {
  const isSure = (sighting: Sighting) => sighting.speciesId !== null && (sighting.speciesScore ?? 0) >= sureScore;
  const sure = sightings.filter(isSure);
  const voters = sure.length ? sure : sightings;
  const named = new Set(voters.flatMap(sighting => (sighting.speciesScore === null ? [] : (sighting.speciesId ?? []))));

  const votes = new Map<number, { total: number; best: number }>();
  for (const sighting of voters) {
    const scores = new Map<number, number>();
    // A sure identification, or one set by hand, votes for its species alone.
    if (!isSure(sighting)) for (const { speciesId, score } of sighting.alternatives ?? []) scores.set(speciesId, score);
    if (sighting.speciesId !== null && sighting.speciesScore !== null)
      scores.set(sighting.speciesId, sighting.speciesScore);

    for (const [speciesId, score] of scores) {
      if (!named.has(speciesId)) continue;
      const vote = votes.get(speciesId) ?? { total: 0, best: 0 };
      const own = sighting.speciesId === speciesId ? score : 0;
      votes.set(speciesId, { total: vote.total + score, best: Math.max(vote.best, own) });
    }
  }
  const winner = [...votes].sort(([, a], [, b]) => b.total - a.total)[0];

  return { speciesId: winner?.[0] ?? null, speciesScore: winner?.[1].best ?? null };
};
