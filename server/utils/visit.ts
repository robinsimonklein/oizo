import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import {
  awaitsIdentification,
  maxSimultaneous,
  MOST_VISITS,
  type Recording,
  LEGACY_PRE_ROLL,
  videoSpan,
  type Visit,
  type VisitDetail,
  type VisitNeighbor,
  type VisitSpecies,
} from '../../shared/utils/visit';
import type {
  detectionTable,
  favoriteTable,
  siteTable,
  speciesTable,
  visitSpeciesTable,
  visitTable,
} from '../database/schema';
import { useDrizzle } from './drizzle';
import { fetchRecordings } from './frigate';
import { isSure, presenceEnd } from './grouping';
import { PATIENCE } from './retries';
import { currentPreRoll, FRIGATE_PRE_CAPTURE } from './pre-roll';
import { getSettings } from './settings';
import { speciesName } from './species';

type DetectionRow = typeof detectionTable.$inferSelect;
type VisitRow = typeof visitTable.$inferSelect & {
  site: typeof siteTable.$inferSelect;
  species: (typeof visitSpeciesTable.$inferSelect & { species: typeof speciesTable.$inferSelect })[];
  detections: DetectionRow[];
  /** Those of the account asking, if one does: see `ownFavorites`. */
  favorites?: (typeof favoriteTable.$inferSelect)[];
};

/** The relations `toVisit` needs, but for the favorites. */
export const visitWith = {
  site: true,
  species: { with: { species: true } },
  detections: true,
} as const;

/** The relation that tells whether a visit is a favorite of the account asking, never of another one. */
export const ownFavorites = (userId: string) => ({ favorites: { where: { userId } } }) as const;

/** Among the detections that have an image: the best recognized, of the species given first. */
const coverOf = (detections: DetectionRow[], speciesId?: number | null) => {
  const rank = (detection: DetectionRow) =>
    (speciesId !== undefined && detection.speciesId === speciesId ? 2 : 0) + (detection.speciesScore ?? 0);

  return detections
    .filter(detection => detection.hasSnapshot)
    .sort((a, b) => rank(b) - rank(a) || (b.score ?? 0) - (a.score ?? 0))[0];
};

const headcount = (detections: DetectionRow[]) =>
  maxSimultaneous(detections.map(item => ({ startedAt: item.startedAt, endedAt: presenceEnd(item) })));

export const toVisit = (visit: VisitRow, locale: Locale = DEFAULT_LOCALE): Visit => {
  const { id, favorites, lockedAt, startedAt, endedAt, site, detections } = visit;
  const { sureSpeciesScore } = getSettings();
  const over = endedAt !== null;

  const identified: VisitSpecies[] = visit.species.map(row => {
    const own = detections.filter(detection => detection.speciesId === row.speciesId);
    const cover = coverOf(own, row.speciesId);
    // A bird set by hand does not vouch for the others of its species: they may be another one.
    const reviewed = own.length > 0 && own.every(detection => detection.reviewedAt !== null);
    const sure = isSure({ score: row.score, reviewed }, sureSpeciesScore);
    return {
      id: row.speciesId,
      name: speciesName(row.species, locale),
      scientificName: row.species.scientificName,
      birds: row.birds,
      detections: row.detections,
      score: row.score,
      sure,
      reviewed,
      toReview: over && !sure,
      coverId: cover?.id ?? null,
      coverBox: cover?.box ?? null,
      color: row.species.color,
    };
  });

  // Birds without species yet whose identification is still to come.
  const waiting = detections.filter(
    detection => detection.speciesId === null && awaitsIdentification(detection, PATIENCE),
  );
  // Birds the model could not name: to name, or to remove if they were not birds.
  const unnamed = detections.filter(detection => detection.speciesId === null && !waiting.includes(detection));
  const unknownCover = coverOf(unnamed);
  const species = unnamed.length
    ? [
        ...identified,
        {
          id: null,
          name: null,
          scientificName: null,
          birds: headcount(unnamed),
          detections: unnamed.length,
          score: null,
          sure: false,
          reviewed: false,
          toReview: over,
          coverId: unknownCover?.id ?? null,
          coverBox: unknownCover?.box ?? null,
        },
      ]
    : identified;

  const cover =
    coverOf(detections.filter(detection => species.some(item => item.sure && item.id === detection.speciesId))) ??
    coverOf(detections);

  return {
    id,
    species,
    identifying: waiting.length > 0,
    toReview: species.some(item => item.toReview),
    favorite: !!favorites?.length,
    locked: lockedAt !== null,
    siteId: site.id,
    site: site.name,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt?.toISOString() ?? null,
    birds: headcount(detections),
    coverId: cover?.id ?? null,
    coverBox: cover?.box ?? null,
  };
};

/** A visit's birds for its page, from the first to the last. */
export const toVisitDetections = (
  detections: (DetectionRow & {
    species: typeof speciesTable.$inferSelect | null;
    reviewer?: { name: string } | null;
  })[],
  locale: Locale = DEFAULT_LOCALE,
  videoShift: number | null = null,
): VisitDetail['detections'] =>
  [...detections]
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
    .map(detection => ({
      id: detection.id,
      startedAt: detection.startedAt.toISOString(),
      endedAt: detection.endedAt?.toISOString() ?? null,
      lastSeenAt: detection.lastSeenAt?.toISOString() ?? null,
      species: detection.species ? speciesName(detection.species, locale) : null,
      speciesScore: detection.speciesScore,
      speciesId: detection.speciesId,
      reviewed: detection.reviewedAt !== null,
      reviewedAt: detection.reviewedAt?.toISOString() ?? null,
      reviewedBy: detection.reviewer?.name ?? null,
      identifying: awaitsIdentification(detection, PATIENCE),
      hasSnapshot: detection.hasSnapshot,
      videoShift: detection.videoShift ?? videoShift ?? 0,
    }));

/** How long a visit's page waits for Frigate's recordings: without them, its video is taken as having no gap. */
const RECORDINGS_TIMEOUT = 3000;

/**
 * The Frigate recordings a visit's video joins end to end, from `preRoll` seconds before its start to `VIDEO_TAIL`
 * after its end.
 */
export const recordingsBetween = (
  frigateUrl: string,
  camera: string,
  startedAt: Date,
  endedAt: Date | null,
  preRoll: number,
  timeout?: number,
) => {
  const { start, end } = videoSpan(startedAt, endedAt, preRoll);
  return fetchRecordings(
    frigateUrl,
    camera,
    new Date(Math.round(start * 1000)),
    new Date(Math.round(end * 1000)),
    timeout,
  );
};

/**
 * How many seconds before a visit's start its video starts: the copy's own, or the camera's current pre-roll for a
 * video Frigate still cuts.
 */
export const visitPreRoll = async (visit: {
  clipSavedAt: Date | null;
  clipPreRoll: number | null;
  detections: { camera: { frigateName: string } }[];
}) => {
  if (visit.clipSavedAt) return visit.clipPreRoll ?? LEGACY_PRE_ROLL;
  const camera = visit.detections[0]?.camera.frigateName;
  return camera ? currentPreRoll(camera) : FRIGATE_PRE_CAPTURE;
};

/**
 * Where a visit's video starts and the Frigate recordings it is made of. A copied video came with both; a video Frigate
 * still cuts starts at the camera's current pre-roll, and its recordings are asked from Frigate: without them (Frigate
 * unreachable, or gone) the page stays readable, only a bird's place in the video is less precise.
 */
export const visitVideo = async (visit: {
  startedAt: Date;
  endedAt: Date | null;
  clipSavedAt: Date | null;
  clipRecordings: Recording[] | null;
  clipPreRoll: number | null;
  detections: { camera: { frigateName: string } }[];
}): Promise<{ recordings: Recording[]; preRoll: number }> => {
  const preRoll = await visitPreRoll(visit);
  if (visit.clipSavedAt && visit.clipRecordings) return { recordings: visit.clipRecordings, preRoll };

  const { frigateUrl } = getSettings();
  const camera = visit.detections[0]?.camera.frigateName;
  if (!frigateUrl || !camera) return { recordings: [], preRoll };
  const recordings = await recordingsBetween(
    frigateUrl,
    camera,
    visit.startedAt,
    visit.endedAt,
    preRoll,
    RECORDINGS_TIMEOUT,
  ).catch(() => []);
  return { recordings, preRoll };
};

export type VisitFilter = {
  since?: Date;
  /** Those that began before that moment: the page after the visits already listed, or a day to go back to. */
  before?: Date;
  speciesId?: number;
  siteId?: number;
  toReview?: boolean;
  /** The account asking: its favorites are marked. Without it (a shared link), none is. */
  userId?: string;
  /** The favorites of `userId` only. */
  favorite?: boolean;
  /** At most this many, up to `MOST_VISITS`. */
  limit?: number;
};

/** The visits, from most recent to oldest. Without a period or a limit, the last 100. */
export const findVisits = async (
  { since, before, speciesId, siteId, toReview, userId = '', favorite, limit }: VisitFilter = {},
  locale: Locale = DEFAULT_LOCALE,
) => {
  const where = {
    ...(toReview && { endedAt: { isNotNull: true as const } }),
    ...(favorite && { favorites: { userId } }),
    ...((since || before) && { startedAt: { ...(since && { gte: since }), ...(before && { lt: before }) } }),
    ...(speciesId && { species: { speciesId } }),
    ...(siteId && { siteId }),
  };

  const visits = await useDrizzle().query.visitTable.findMany({
    // Drizzle rejects a `where` with `undefined` or a meaningless one: the key is only added when it is useful.
    ...(Object.keys(where).length && { where }),
    orderBy: { startedAt: 'desc' },
    // Those to review are sorted out after the query: the limit is applied to what remains.
    limit: toReview ? MOST_VISITS : Math.min(limit ?? (since || favorite ? MOST_VISITS : 100), MOST_VISITS),
    with: { ...visitWith, ...ownFavorites(userId) },
  });

  const result = visits.map(visit => toVisit(visit, locale));
  // A visit still being identified is not to be reviewed right away.
  return toReview ? result.filter(visit => visit.toReview && !visit.identifying).slice(0, limit) : result;
};

/** The visits of the same site just before and just after, for a merge. */
export const neighbours = async (
  { id, siteId, startedAt }: { id: number; siteId: number; startedAt: Date },
  locale: Locale = DEFAULT_LOCALE,
): Promise<Pick<VisitDetail, 'older' | 'newer'>> => {
  const db = useDrizzle();
  const [older, newer] = await Promise.all([
    db.query.visitTable.findFirst({
      where: { siteId, id: { ne: id }, startedAt: { lte: startedAt } },
      orderBy: { startedAt: 'desc' },
      with: visitWith,
    }),
    db.query.visitTable.findFirst({
      where: { siteId, id: { ne: id }, startedAt: { gt: startedAt } },
      orderBy: { startedAt: 'asc' },
      with: visitWith,
    }),
  ]);
  const toNeighbor = (row: VisitRow | undefined): VisitNeighbor | null => {
    if (!row) return null;
    const visit = toVisit(row, locale);
    return { id: visit.id, startedAt: visit.startedAt, species: visit.species, identifying: visit.identifying };
  };
  return { older: toNeighbor(older), newer: toNeighbor(newer) };
};
