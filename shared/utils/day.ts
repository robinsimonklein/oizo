import { sunDay } from './sun';
import { DAY, MINUTE } from './time';
import { newSince } from './stats';
import type { Visit } from './visit';

// A day of visits as the home page tells it: which day to show, its thread, what stood out, and what to expect in the
// morning. Computed in the browser: days follow its time zone.

type Position = { latitude: number; longitude: number };

export type ShownDay = {
  /** The day, from midnight to midnight, as in the visits list. */
  from: Date;
  to: Date;
  /** Until dawn, the day that just ended. */
  over: boolean;
  /** With a position: when the sun rises and sets that day. */
  sunrise: Date | null;
  sunset: Date | null;
};

const midnight = (day: Date, offset = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);

/** The day before one, or `days` before it, from its midnight. */
export const daysBefore = (day: Date, days = 1) => midnight(day, -days);

/**
 * The day to show at `now`: today, or the day before until it is light enough for birds (civil dawn), unless today
 * already `started` with a bird of the night.
 */
export const shownDay = (now: Date, position?: Position | null, started = false): ShownDay => {
  const today = position ? sunDay(now, position.latitude, position.longitude) : null;
  const over = !started && !!today && now < today.dawn;
  const from = midnight(now, over ? -1 : 0);
  const sun = over ? sunDay(from, position!.latitude, position!.longitude) : today;
  return { from, to: midnight(from, 1), over, sunrise: sun?.sunrise ?? null, sunset: sun?.sunset ?? null };
};

/** Around sunrise and sunset, how long the sky keeps its colors on the sun's side of the horizon. */
const LOW_SUN = 30 * MINUTE;

/** Dawn or dusk at `now`: from civil dawn to half an hour after sunrise, and the reverse in the evening. */
export const twilightAt = (now: Date, { latitude, longitude }: Position): 'dawn' | 'dusk' | null => {
  const sun = sunDay(now, latitude, longitude);
  if (!sun) return null;
  if (now >= sun.dawn && now.getTime() < sun.sunrise.getTime() + LOW_SUN) return 'dawn';
  if (now.getTime() >= sun.sunset.getTime() - LOW_SUN && now < sun.dusk) return 'dusk';
  return null;
};

/** Without a position, the evening starts at a fixed hour. */
const EVENING_HOUR = 18;

/** Whether the day shown is drawing to an end: it can be compared with the one before. */
export const isEvening = (now: Date, { over, sunset }: Pick<ShownDay, 'over' | 'sunset'>) =>
  !over && (sunset ? now.getTime() >= sunset.getTime() - LOW_SUN : now.getHours() >= EVENING_HOUR);

type DayVisit = Pick<Visit, 'id' | 'siteId' | 'species' | 'startedAt' | 'endedAt' | 'birds' | 'coverId'>;

/** The visits that began from `from` to `to`, excluded. */
export const visitsBetween = <V extends Pick<Visit, 'startedAt'>>(visits: V[], from: Date, to: Date) =>
  visits.filter(({ startedAt }) => {
    const at = Date.parse(startedAt);
    return at >= from.getTime() && at < to.getTime();
  });

const lengthOf = ({ startedAt, endedAt }: Pick<Visit, 'startedAt' | 'endedAt'>) =>
  endedAt ? Date.parse(endedAt) - Date.parse(startedAt) : 0;

const namedSpecies = ({ species }: Pick<Visit, 'species'>) => species.filter(({ id }) => id !== null).length;

/** The image that stands for a visit: that of its most seen species, otherwise its own. */
export const visitCover = ({ species, coverId }: Pick<Visit, 'species' | 'coverId'>) =>
  species.find(item => item.coverId)?.coverId ?? coverId;

/** What makes a species of a visit stand out on its site, from the strongest. */
const STANDOUTS = ['new', 'back', 'rare'] as const;
export type StandoutKind = (typeof STANDOUTS)[number];
/** `previousAt`: the visit before with this species on the site, null for its first one. */
export type Standout = { visitId: number; speciesId: number; kind: StandoutKind; previousAt: string | null };

/** A species not seen on a site for this long is back, and no longer just passing by again. */
export const LONG_ABSENCE = 21 * DAY;

/**
 * How a species seen at `at` stands out: `previous` is the last time it came on the site, `first` the site's very first
 * visit (while the feeder settles, no species is told as new), `rare` whether it is rare in the sector at that date.
 */
export const standoutOf = (at: Date, previous: Date | null, first: Date, rare: boolean): StandoutKind | null => {
  if (!previous && newSince(at, first.toISOString()) <= at) return 'new';
  if (previous && at.getTime() - previous.getTime() >= LONG_ABSENCE) return 'back';
  return rare ? 'rare' : null;
};

/** How long a species was away: in weeks, then in months. */
export const absenceOf = (from: string, to: string): { unit: 'weeks' | 'months'; count: number } => {
  const days = (Date.parse(to) - Date.parse(from)) / DAY;
  return days < 60 ? { unit: 'weeks', count: Math.floor(days / 7) } : { unit: 'months', count: Math.floor(days / 30) };
};

/** Why a visit is the highlight, from the strongest: one of its species, several of them, or its length. */
const REASONS = [...STANDOUTS, 'together', 'several', 'longest'] as const;
export type HighlightReason =
  | { kind: StandoutKind; species: string; coverId: string | null; previousAt: string | null }
  | { kind: 'together' | 'several' | 'longest' };

/** Whether a reason comes from a species: it then stands on its own, however few visits the day had. */
export const isStandout = (reason: HighlightReason) => 'species' in reason;

const reasonOf = (visit: DayVisit, standouts: Standout[]): HighlightReason => {
  const [strongest] = standouts
    .flatMap(({ visitId, speciesId, kind, previousAt }) => {
      // Not one still doubtful: a new species is first of all a likely mistake.
      const found =
        visitId === visit.id && visit.species.find(({ id, sure, toReview }) => id === speciesId && sure && !toReview);
      return found ? [{ kind, species: found.name ?? '', coverId: found.coverId, previousAt }] : [];
    })
    .toSorted((a, b) => STANDOUTS.indexOf(a.kind) - STANDOUTS.indexOf(b.kind));
  if (strongest) return strongest;
  if (namedSpecies(visit) < 2) return { kind: 'longest' };
  // More birds at once than any of its species had: two species at least were there at the same time.
  return { kind: visit.birds > Math.max(...visit.species.map(({ birds }) => birds)) ? 'together' : 'several' };
};

export type Highlight<V> = { visit: V; reason: HighlightReason };

/**
 * The highlight of a day: the visit with the strongest reason, the longest one of those that share it. A visit in
 * progress has not said it all, and one without an image has nothing to show.
 */
export const dayHighlight = <V extends DayVisit>(visits: V[], standouts: Standout[]): Highlight<V> | null =>
  visits
    .filter(visit => visit.endedAt && visitCover(visit))
    .map(visit => ({ visit, reason: reasonOf(visit, standouts) }))
    .toSorted(
      (a, b) =>
        REASONS.indexOf(a.reason.kind) - REASONS.indexOf(b.reason.kind) || lengthOf(b.visit) - lengthOf(a.visit),
    )[0] ?? null;

/** Below this many visits, a day has nothing to stand out from, unless a species does by itself. */
const HIGHLIGHT_FROM = 3;

/** Passages of a species closer than this, one's end to the next one's start, are told together. */
const CLOSE = 30 * MINUTE;

export type ThreadEntry<V> =
  | {
      kind: 'visits';
      /** One visit, or close passages of the same species, the latest first. */
      visits: V[];
      live: boolean;
      /** Why it is the highlight of the day, null when it is not. */
      highlight: HighlightReason | null;
      /** The very first visit of the day. */
      first: boolean;
    }
  | { kind: 'sunrise'; at: Date };

/** The single species of a visit, when it can be told with others of the same one. */
const soleSpecies = ({ species }: DayVisit) => (species.length === 1 ? species[0]!.id : null);

/**
 * The thread of a day, newest first: the visits in progress, then the others, with close passages of the same single
 * species on a site told together, and the sunrise at its time once it is past.
 */
export const dayThread = <V extends DayVisit>(
  visits: V[],
  sunrise: Date | null,
  now: Date,
  standouts: Standout[],
): ThreadEntry<V>[] => {
  const ordered = visits.toSorted(
    (a, b) => Number(!b.endedAt) - Number(!a.endedAt) || Date.parse(b.startedAt) - Date.parse(a.startedAt),
  );
  const best = dayHighlight(ordered, standouts);
  const highlight = best && (ordered.length >= HIGHLIGHT_FROM || isStandout(best.reason)) ? best : null;
  const first = ordered.length
    ? ordered.reduce((earliest, visit) => (visit.startedAt < earliest.startedAt ? visit : earliest))
    : null;

  const entries: ThreadEntry<V>[] = [];
  let sunShown = !sunrise || sunrise > now;
  for (const visit of ordered) {
    if (!sunShown && visit.endedAt && Date.parse(visit.startedAt) < sunrise!.getTime()) {
      entries.push({ kind: 'sunrise', at: sunrise! });
      sunShown = true;
    }
    const entry = entries.at(-1);
    if (entry?.kind === 'visits' && !entry.live && !entry.highlight && visit !== highlight?.visit) {
      const next = entry.visits.at(-1)!;
      const species = soleSpecies(visit);
      const close = Date.parse(next.startedAt) - Date.parse(visit.endedAt!) <= CLOSE;
      if (species !== null && species === soleSpecies(next) && visit.siteId === next.siteId && close) {
        entry.visits.push(visit);
        entry.first ||= visit === first;
        continue;
      }
    }
    entries.push({
      kind: 'visits',
      visits: [visit],
      live: !visit.endedAt,
      highlight: visit === highlight?.visit ? highlight.reason : null,
      first: visit === first,
    });
  }
  if (!sunShown) entries.push({ kind: 'sunrise', at: sunrise! });
  return entries;
};

export type SpeciesOfDay = { id: number; name: string; coverId: string | null; visits: number };

/** The species of some visits, the most seen first, each with its best image and how many visits it came in. */
export const speciesOfVisits = (visits: Pick<Visit, 'species'>[]): SpeciesOfDay[] => {
  const found = new Map<number, SpeciesOfDay & { score: number }>();
  for (const { species } of visits) {
    for (const { id, name, coverId, score } of species) {
      if (id === null) continue;
      const known = found.get(id) ?? { id, name: name ?? '', coverId: null, visits: 0, score: -1 };
      known.visits++;
      if (coverId && (score ?? 0) > known.score) Object.assign(known, { coverId, score: score ?? 0 });
      found.set(id, known);
    }
  }
  return [...found.values()]
    .sort((a, b) => b.visits - a.visits)
    .map(({ id, name, coverId, visits: count }) => ({ id, name, coverId, visits: count }));
};

/** The days looked at to tell when the first bird usually comes, and how many of them must have had a visit. */
export const USUAL_DAYS = 14;
const LEAST_DAYS = 5;
const ROUNDED_TO = 10;

/**
 * When the first bird of a day usually comes, in minutes after midnight, rounded to ten: the median over the last days
 * that had a visit. Null when too few of them did.
 */
export const usualFirstVisit = (visits: Pick<Visit, 'startedAt'>[], now: Date): number | null => {
  const from = daysBefore(now, USUAL_DAYS);
  const firsts = new Map<string, number>();
  for (const { startedAt } of visitsBetween(visits, from, midnight(now))) {
    const at = new Date(startedAt);
    const minutes = at.getHours() * 60 + at.getMinutes();
    firsts.set(at.toDateString(), Math.min(firsts.get(at.toDateString()) ?? DAY, minutes));
  }
  if (firsts.size < LEAST_DAYS) return null;
  const sorted = [...firsts.values()].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = (sorted[Math.ceil(middle) - 1]! + sorted[Math.floor(middle)]!) / 2;
  return Math.round(median / ROUNDED_TO) * ROUNDED_TO;
};

/** Past the usual time by this much, the first bird is late: no longer a question. */
const LATE = 10;

/** What to say of a day without any visit yet: when the first bird is expected, that it is late, or nothing of it. */
export const firstVisitOutlook = (usual: number | null, now: Date): 'expected' | 'late' | 'unknown' => {
  if (usual === null) return 'unknown';
  return now.getHours() * 60 + now.getMinutes() <= usual + LATE ? 'expected' : 'late';
};
