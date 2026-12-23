import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import {
  awaitsIdentification,
  maxSimultaneous,
  MOST_VISITS,
  type Recording,
  VIDEO_PADDING,
  type Visit,
  type VisitDetail,
  type VisitSpecies,
} from '../../shared/utils/visit';
import type { detectionTable, siteTable, speciesTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { fetchRecordings } from './frigate';
import { isSure, presenceEnd } from './grouping';
import { MAX_ATTEMPTS } from './identification';
import { getSettings } from './settings';
import { speciesName } from './species';

type DetectionRow = typeof detectionTable.$inferSelect;
type VisitRow = typeof visitTable.$inferSelect & {
  site: typeof siteTable.$inferSelect;
  species: (typeof visitSpeciesTable.$inferSelect & { species: typeof speciesTable.$inferSelect })[];
  detections: DetectionRow[];
};

/** The relations `toVisit` needs. */
export const visitWith = {
  site: true,
  species: { with: { species: true } },
  detections: true,
} as const;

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
  const { id, favoriteAt, lockedAt, startedAt, endedAt, site, detections } = visit;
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
    detection => detection.speciesId === null && awaitsIdentification(detection, MAX_ATTEMPTS),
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
    favorite: favoriteAt !== null,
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
  detections: (DetectionRow & { species: typeof speciesTable.$inferSelect | null })[],
  locale: Locale = DEFAULT_LOCALE,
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
      identifying: awaitsIdentification(detection, MAX_ATTEMPTS),
      hasSnapshot: detection.hasSnapshot,
    }));

/**
 * Frigate's recordings that make up a visit's video. Without them (Frigate unreachable, or gone) the page stays
 * readable, only a bird's place in the video is less precise.
 */
/** How long a visit's page waits for Frigate's recordings: without them, its video is taken as having no gap. */
const RECORDINGS_TIMEOUT = 3000;

/** The Frigate recordings a visit's video joins end to end, between its padded start and end. */
export const recordingsBetween = (
  frigateUrl: string,
  camera: string,
  startedAt: Date,
  endedAt: Date | null,
  timeout?: number,
) => {
  const padding = VIDEO_PADDING * 1000;
  return fetchRecordings(
    frigateUrl,
    camera,
    new Date(startedAt.getTime() - padding),
    new Date((endedAt?.getTime() ?? Date.now()) + padding),
    timeout,
  );
};

export const visitRecordings = async (visit: {
  startedAt: Date;
  endedAt: Date | null;
  clipSavedAt: Date | null;
  clipRecordings: Recording[] | null;
  detections: { camera: { frigateName: string } }[];
}) => {
  // A copied video came with its recordings: Frigate is only asked about a video it still cuts itself.
  if (visit.clipSavedAt && visit.clipRecordings) return visit.clipRecordings;

  const { frigateUrl } = getSettings();
  const camera = visit.detections[0]?.camera.frigateName;
  if (!frigateUrl || !camera) return [];
  return recordingsBetween(frigateUrl, camera, visit.startedAt, visit.endedAt, RECORDINGS_TIMEOUT).catch(() => []);
};

export type VisitFilter = {
  since?: Date;
  /** Those that began before that moment: the page after the visits already listed, or a day to go back to. */
  before?: Date;
  speciesId?: number;
  siteId?: number;
  toReview?: boolean;
  favorite?: boolean;
  /** At most this many, up to `MOST_VISITS`. */
  limit?: number;
};

/** The visits, from most recent to oldest. Without a period or a limit, the last 100. */
export const findVisits = async (
  { since, before, speciesId, siteId, toReview, favorite, limit }: VisitFilter = {},
  locale: Locale = DEFAULT_LOCALE,
) => {
  const where = {
    ...(toReview && { endedAt: { isNotNull: true as const } }),
    ...(favorite && { favoriteAt: { isNotNull: true as const } }),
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
    with: visitWith,
  });

  const result = visits.map(visit => toVisit(visit, locale));
  // A visit still being identified is not to be reviewed right away.
  return toReview ? result.filter(visit => visit.toReview && !visit.identifying).slice(0, limit) : result;
};

/** The visits of the same site just before and just after, for a merge. */
export const neighbours = async ({ id, siteId, startedAt }: { id: number; siteId: number; startedAt: Date }) => {
  const db = useDrizzle();
  const [previous, next] = await Promise.all([
    db.query.visitTable.findFirst({
      where: { siteId, id: { ne: id }, startedAt: { lte: startedAt } },
      orderBy: { startedAt: 'desc' },
      columns: { id: true },
    }),
    db.query.visitTable.findFirst({
      where: { siteId, id: { ne: id }, startedAt: { gt: startedAt } },
      orderBy: { startedAt: 'asc' },
      columns: { id: true },
    }),
  ]);
  return { previousId: previous?.id ?? null, nextId: next?.id ?? null };
};
