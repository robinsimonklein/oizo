import type { Translate } from './locale';
import type { SunMoment } from './sun';
import type { Weather } from './weather';

export type Visit = {
  id: number;
  speciesId: number | null;
  /** Name in the language of the request, empty as long as the species is not recognized. */
  species: string | null;
  scientificName: string | null;
  speciesScore: number | null;
  /** Detections are still waiting to be identified. */
  identifying: boolean;
  /** Species confirmed or corrected by hand. */
  reviewed: boolean;
  /** Species suggested without enough confidence, to confirm or correct. */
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
  /** Number of birds seen at the same time, at most. */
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
    /** Species set by hand on this detection. */
    reviewed: boolean;
  }[];
  /** The video is copied into the application (otherwise it comes from Frigate, as long as it keeps it). */
  clip: boolean;
  /** Frigate recordings that make up the video, in milliseconds. */
  recordings: Recording[];
  /** The other visits of the same site at the same time: other species seen alongside. */
  companions: Visit[];
  /** Neighboring visits of the same site, to merge with. */
  previousId: number | null;
  nextId: number | null;
};

/** Name displayed in place of the species: being identified, or never recognized. */
export const speciesLabel = (
  t: Translate,
  { species, identifying }: { species: string | null; identifying: boolean },
) => species ?? t(identifying ? 'visit.identifying' : 'visit.unknownSpecies');

export type Recording = { start: number; end: number };

/** Margin of the video before and after the visit, in seconds. */
export const VIDEO_PADDING = 2;

/** A visit's headcount: the largest number of simultaneous detections. */
export const maxSimultaneous = (detections: { startedAt: Date; endedAt: Date | null }[]) => {
  const changes = detections
    .flatMap(({ startedAt, endedAt }) => [
      { at: startedAt.getTime(), delta: 1 },
      { at: endedAt?.getTime() ?? Infinity, delta: -1 },
    ])
    // At equal instants, a departure counts before an arrival.
    .sort((a, b) => a.at - b.at || a.delta - b.delta);

  let present = 0;
  return changes.reduce((max, { delta }) => Math.max(max, (present += delta)), 0);
};

/**
 * A visit's headcount, counted on the detections of its species only: an unidentified bird, or one taken for another
 * species, present at the same time may well be another species, which has (or will have) its own visit. A species
 * set by hand on the visit is also set on its detections. A visit without species, or without any detection of its
 * species, counts all of them.
 */
export const visitBirds = ({
  speciesId,
  detections,
}: {
  speciesId: number | null;
  detections: { startedAt: Date; endedAt: Date | null; speciesId: number | null }[];
}) => {
  const own = detections.filter(detection => detection.speciesId === speciesId);
  return maxSimultaneous(speciesId === null || !own.length ? detections : own);
};

/**
 * Position of an instant in the video, in seconds. The video joins the recordings end to end: what was not
 * recorded takes no room in it.
 */
export const videoPosition = (recordings: Recording[], visitStart: number, at: number) => {
  const from = visitStart - VIDEO_PADDING * 1000;
  if (!recordings.length) return (at - from) / 1000;

  return (
    recordings.reduce((total, { start, end }) => total + Math.max(0, Math.min(end, at) - Math.max(start, from)), 0) /
    1000
  );
};

/**
 * Length the video should have, in seconds, once the visit is over: the recordings between its padded start and end.
 * Frigate cuts the end where asked, but starts on the key frame before the asked start (a key frame every few seconds,
 * depending on the camera): the video's real length minus this one is what Frigate added at the start.
 */
export const videoLength = (recordings: Recording[], visitStart: number, visitEnd: number) =>
  videoPosition(recordings, visitStart, visitEnd + VIDEO_PADDING * 1000);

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

export const needsReview = (
  { speciesScore, reviewed }: { speciesScore: number | null; reviewed?: boolean },
  sureScore: number,
) => !reviewed && speciesScore !== null && speciesScore < sureScore;
