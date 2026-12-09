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
 * taking place at the same time.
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
    const host = groups
      .filter(fits)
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

/** A visit's species: among the sure identifications if there are any, the one with the most accumulated confidence. */
export const speciesOf = (sightings: Sighting[], sureScore: number) => {
  const sure = sightings.filter(sighting => (sighting.speciesScore ?? 0) >= sureScore);
  const votes = new Map<number, { total: number; best: number }>();
  for (const { speciesId, speciesScore } of sure.length ? sure : sightings) {
    if (speciesId === null || speciesScore === null) continue;
    const vote = votes.get(speciesId) ?? { total: 0, best: 0 };
    votes.set(speciesId, { total: vote.total + speciesScore, best: Math.max(vote.best, speciesScore) });
  }
  const winner = [...votes].sort(([, a], [, b]) => b.total - a.total)[0];

  return { speciesId: winner?.[0] ?? null, speciesScore: winner?.[1].best ?? null };
};
