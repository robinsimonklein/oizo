import type { Translate } from './locale';
import type { VisitRarity } from './species';
import type { SunMoment } from './sun';
import type { Weather } from './weather';

/** One species seen during a visit, or its birds left without species (`id` empty). */
export type VisitSpecies = {
  id: number | null;
  /** Name in the language of the request, empty for birds without species. */
  name: string | null;
  scientificName: string | null;
  /** Birds of the species seen at the same time, at most. */
  birds: number;
  detections: number;
  /** The model's best confidence for the species. */
  score: number | null;
  /** Every bird set by hand, or the model was sure at least once. */
  sure: boolean;
  /** Every bird of the species set by hand. */
  reviewed: boolean;
  /** Suggested without enough confidence, or not identified: to confirm or correct, once the visit is over. */
  toReview: boolean;
  /** Its best image. */
  coverId: string | null;
  coverBox: Box | null;
  /** The color it holds on every screen (a slot from 1, see `SPECIES_COLORS`), when it is a usual one. */
  color?: number | null;
  /** How common the species is in the site's sector at the time of the visit (visit page only). */
  rarity?: VisitRarity | null;
};

/** A moment of activity on a site: birds of any species, until none has been seen for a while. */
export type Visit = {
  id: number;
  /** The species seen, the most seen first; birds without species last. */
  species: VisitSpecies[];
  /** Detections are still waiting to be identified. */
  identifying: boolean;
  /** One of its species is to confirm or correct. */
  toReview: boolean;
  favorite: boolean;
  /** Merged or split by hand. */
  locked: boolean;
  siteId: number;
  site: string;
  /** ISO date. */
  startedAt: string;
  /** Empty while the visit is in progress. */
  endedAt: string | null;
  /** Number of birds seen at the same time, at most, all species together. */
  birds: number;
  /** Detection whose image represents the visit. */
  coverId: string | null;
  /** That detection's bird in its snapshot, to frame it when several birds share the image. */
  coverBox: Box | null;
};

/** A bird's box in Frigate's snapshot, relative to the image: x, y, width, height, between 0 and 1. */
export type Box = [number, number, number, number];

export type VisitDetail = Visit & {
  /** The weather on arrival, if the site is placed. */
  weather: Weather | null;
  /** Arrival relative to the sun, for example "25 min after sunrise" (see `sunMomentLabel`). */
  sun: SunMoment | null;
  detections: {
    id: string;
    startedAt: string;
    endedAt: string | null;
    /** The last time the bird was actually seen, when Frigate said so: its end comes seconds later. */
    lastSeenAt: string | null;
    species: string | null;
    speciesScore: number | null;
    speciesId: number | null;
    identifying: boolean;
    hasSnapshot: boolean;
    /** When the video shows the bird, against its own times, in milliseconds (measured, see `video-shift.ts`). */
    videoShift: number;
    /** Species set by hand on this detection. */
    reviewed: boolean;
    /** When, and by whom (the account's name, empty when unknown): who vouches for the species. */
    reviewedAt: string | null;
    reviewedBy: string | null;
  }[];
  /** The video is copied into the application (otherwise it comes from Frigate, as long as it keeps it). */
  clip: boolean;
  /** Frigate recordings that make up the video, in milliseconds. */
  recordings: Recording[];
  /** Seconds of video before the visit's start: what Frigate keeps before a detection when the video was cut. */
  preRoll: number;
  /** The visits of the same site just before and just after, to merge with. */
  older: VisitNeighbor | null;
  newer: VisitNeighbor | null;
};

/** What tells a neighboring visit apart: when it began and who came. */
export type VisitNeighbor = Pick<Visit, 'id' | 'startedAt' | 'species' | 'identifying'>;

/** What the timeline of a visit draws: its species, and each bird's presence along its video. */
export type TimelineVisit = Pick<
  VisitDetail,
  'startedAt' | 'endedAt' | 'identifying' | 'species' | 'detections' | 'recordings' | 'preRoll'
>;

/** What is offered to review a visit's birds suggested as one species, or left unnamed. */
export type ReviewChoices = {
  /** A picture of the suggested species taken here (a detection), to compare with. */
  referenceId: string | null;
  /** The other species to offer, the likeliest first; `score` is the model's, empty for a species only frequent here. */
  suggestions: { id: number; name: string; score: number | null; referenceId: string | null }[];
};

/** Name displayed in place of the species: being identified, or never recognized. */
export const speciesLabel = (
  t: Translate,
  { species, identifying }: { species: string | null; identifying: boolean },
) => species ?? t(identifying ? 'visit.identifying' : 'visit.unknownSpecies');

/**
 * A visit's species in words, the most seen first: "Great tit ×3 and Blue tit". Birds without species count as one
 * more item. `list` joins the items in the reader's language (`formatList`).
 */
export const visitSpeciesLabel = (
  t: Translate,
  list: (_items: string[]) => string,
  { species, identifying }: { species: { name: string | null; birds: number }[]; identifying: boolean },
) => {
  if (!species.length) return speciesLabel(t, { species: null, identifying });
  return list(species.map(({ name, birds }) => `${name ?? t('visit.unknownSpecies')}${birds > 1 ? ` ×${birds}` : ''}`));
};

/** The most visits one answer holds; a list asks for the older ones with `before`, or goes back to a day. */
export const MOST_VISITS = 1000;

/** A day of the calendar where the date is read (the browser's), as `2026-12-08`: the `day` of the visits list. */
export const dayKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');

export type Recording = { start: number; end: number };

/** Margin of the video after the visit's end, in seconds. */
export const VIDEO_TAIL = 2;

/**
 * What a visit's video spans, in seconds since 1970 as Frigate's addresses take them: from `preRoll` before its start
 * to `VIDEO_TAIL` after its end, or after now while it goes on.
 */
export const videoSpan = (startedAt: Date, endedAt: Date | null, preRoll: number, now = Date.now()) => ({
  start: startedAt.getTime() / 1000 - preRoll,
  end: (endedAt?.getTime() ?? now) / 1000 + VIDEO_TAIL,
});

/**
 * Margin of the video before the visit's start, in seconds, for videos copied before it was kept with them: they were
 * all cut this long before. Since then it is what Frigate keeps before a detection (`pre_capture`), read in its
 * configuration (see `server/utils/pre-roll.ts`).
 */
export const LEGACY_PRE_ROLL = 2;

/** When a visit's video starts, in milliseconds: its pre-roll before the visit's start. */
export const videoStart = (visit: { startedAt: string; preRoll: number }) =>
  Date.parse(visit.startedAt) - visit.preRoll * 1000;

/**
 * A headcount: the largest number of simultaneous detections. A bird Frigate saw on a single frame arrives and leaves at
 * the same instant: it was there all the same, and counts.
 */
export const maxSimultaneous = (detections: { startedAt: Date; endedAt: Date | null }[]) => {
  const changes = detections
    .flatMap(({ startedAt, endedAt }) => [
      { at: startedAt.getTime(), delta: 1 },
      { at: Math.max(endedAt?.getTime() ?? Infinity, startedAt.getTime() + 1), delta: -1 },
    ])
    // At equal instants, a departure counts before an arrival.
    .sort((a, b) => a.at - b.at || a.delta - b.delta);

  let present = 0;
  return changes.reduce((max, { delta }) => Math.max(max, (present += delta)), 0);
};

/**
 * Position of an instant in the video, in seconds, the video starting at `from` (see `videoStart`). The video joins
 * the recordings end to end: what was not recorded takes no room in it.
 */
export const videoPosition = (recordings: Recording[], from: number, at: number) => {
  if (!recordings.length) return (at - from) / 1000;

  return (
    recordings.reduce((total, { start, end }) => total + Math.max(0, Math.min(end, at) - Math.max(start, from)), 0) /
    1000
  );
};

/**
 * Position in the video of a moment of a bird, in seconds: as `videoPosition`, on the video's own clock, which is not
 * quite the detections'.
 */
export const birdPosition = (recordings: Recording[], from: number, bird: { videoShift: number }, at: string) =>
  videoPosition(recordings, from, Date.parse(at) + bird.videoShift);

/**
 * The instant shown at a position of the video, in seconds: the reverse of `videoPosition`. Past the last recording,
 * the clock goes on from its end.
 */
export const videoInstant = (recordings: Recording[], from: number, seconds: number) => {
  let left = seconds * 1000;
  let at = from;
  for (const { start, end } of recordings) {
    const begin = Math.max(start, from);
    if (end <= begin) continue;
    if (left <= end - begin) return begin + left;
    left -= end - begin;
    at = end;
  }
  return at + left;
};

/**
 * Length the video should have, in seconds, once the visit is over: the recordings between its padded start and end.
 * Frigate cuts the end where asked, but starts on the key frame before the asked start (a key frame every few seconds,
 * depending on the camera): the video's real length minus this one is what Frigate added at the start.
 */
export const videoLength = (recordings: Recording[], from: number, visitEnd: number) =>
  videoPosition(recordings, from, visitEnd + VIDEO_TAIL * 1000);

/**
 * A lane for each interval, so that those that overlap are drawn one under the other: the first lane that is free when
 * the interval starts. Returned in the order given.
 */
export const packLanes = (intervals: { start: number; end: number }[]) => {
  const ends: number[] = [];
  const lanes = intervals.map(() => 0);
  const order = intervals.map((_, index) => index).sort((a, b) => intervals[a]!.start - intervals[b]!.start);
  for (const index of order) {
    const { start, end } = intervals[index]!;
    const free = ends.findIndex(busy => busy <= start);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = end;
    lanes[index] = lane;
  }
  return lanes;
};

/** Where a video is: seconds played, its length, and what Frigate added before the asked start (see `videoLength`). */
export type Playback = { current: number; duration: number; lead: number };

/**
 * Is a detection still waiting for identification? It needs an image (Frigate gives it at the end), and giving up comes
 * after a few failures.
 */
export const awaitsIdentification = (
  detection: { identifiedAt: Date | null; endedAt: Date | null; hasSnapshot: boolean; identificationAttempts: number },
  maxAttempts: number,
) =>
  !detection.identifiedAt &&
  detection.identificationAttempts < maxAttempts &&
  (!detection.endedAt || detection.hasSnapshot);
