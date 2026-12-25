import { randomBytes } from 'node:crypto';
import { count, eq, min, sql } from 'drizzle-orm';
import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import {
  expiryDate,
  type PublicShare,
  type PublicSite,
  type PublicVisit,
  type PublicVisitDetail,
  type Share,
  type ShareForm,
  shareFormSchema,
  previewImageId,
} from '../../shared/utils/share';
import { sunMoment } from '../../shared/utils/sun';
import type { Visit } from '../../shared/utils/visit';
import { shareTable, visitTable } from '../database/schema';
import { sharePreviewImage } from './detection-media';
import { useDrizzle } from './drizzle';
import { clipPath, fileExists } from './media-store';
import { listSeenSpecies, speciesImages } from './seen-species';
import { getSettings } from './settings';
import { speciesName } from './species';
import { findVisits, toVisit, toVisitDetections, visitVideo, visitWith } from './visit';
import { weatherAt } from './weather';

type ShareRow = typeof shareTable.$inferSelect;

/** How many of a site's latest visits its shared page lists. */
export const SHARED_VISITS = 24;

/** 24 random bytes: 32 URL-safe characters, impossible to guess. */
export const newShareToken = () => randomBytes(24).toString('base64url');

const isExpired = (share: Pick<ShareRow, 'expiresAt'>, now = new Date()) =>
  share.expiresAt !== null && share.expiresAt <= now;

/** Creates a link. Returns `undefined` when what it would share does not exist. */
export const createShare = async (form: ShareForm, userId: string | null, now = new Date()) => {
  const { visitId, siteId, placeLabel, showTimes, showLive, expiry } = shareFormSchema.parse(form);
  const db = useDrizzle();
  const found = visitId
    ? await db.query.visitTable.findFirst({ where: { id: visitId }, columns: { id: true } })
    : await db.query.siteTable.findFirst({ where: { id: siteId! }, columns: { id: true } });
  if (!found) return;

  return db
    .insert(shareTable)
    .values({
      token: newShareToken(),
      visitId: visitId ?? null,
      siteId: siteId ?? null,
      placeLabel: placeLabel || null,
      showTimes,
      // The live image only exists for a site.
      showLive: !!siteId && showLive,
      expiresAt: expiryDate(expiry, now),
      createdBy: userId,
      createdAt: now,
    })
    .returning()
    .get();
};

/** The links, most recent first: all of them, or those of a visit or a site. */
export const listShares = async (
  filter: { visitId?: number; siteId?: number } = {},
  locale: Locale = DEFAULT_LOCALE,
  now = new Date(),
): Promise<Share[]> => {
  const where = {
    ...(filter.visitId && { visitId: filter.visitId }),
    ...(filter.siteId && { siteId: filter.siteId }),
  };
  const rows = await useDrizzle().query.shareTable.findMany({
    ...(Object.keys(where).length && { where }),
    orderBy: { createdAt: 'desc' },
    with: { site: true, visit: { with: { species: { with: { species: true } }, site: true } } },
  });

  return rows.map(row => ({
    id: row.id,
    token: row.token,
    kind: row.visitId !== null ? 'visit' : 'site',
    visitId: row.visitId,
    siteId: row.siteId,
    createdBy: row.createdBy,
    target: row.visit
      ? `${row.visit.species.map(item => speciesName(item.species, locale)).join(', ') || '?'} · ${row.visit.site.name}`
      : (row.site?.name ?? ''),
    targetAt: row.visit?.startedAt.toISOString() ?? null,
    placeLabel: row.placeLabel,
    showTimes: row.showTimes,
    showLive: row.showLive,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
    views: row.views,
    expired: isExpired(row, now),
  }));
};

export const deleteShare = (id: number) =>
  useDrizzle().delete(shareTable).where(eq(shareTable.id, id)).returning().get();

export const findShareById = (id: number) => useDrizzle().query.shareTable.findFirst({ where: { id } });

/** A link that still works: it exists and has not expired. */
export const findActiveShare = async (token: string, now = new Date()) => {
  // Tokens are URL-safe base64: anything else is not one, without asking the database.
  if (!/^[\w-]{16,64}$/.test(token)) return;
  const share = await useDrizzle().query.shareTable.findFirst({ where: { token } });
  return share && !isExpired(share, now) ? share : undefined;
};

export const recordShareView = (share: ShareRow, now = new Date()) =>
  useDrizzle()
    .update(shareTable)
    .set({ views: sql`${shareTable.views} + 1`, lastViewedAt: now })
    .where(eq(shareTable.id, share.id))
    .run();

/** Noon on the day of a moment (in the server's time zone): the day without its time. */
const dayOf = (at: Date) => new Date(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate(), 12));

const toPublicVisit = (visit: Visit, showTimes: boolean): PublicVisit => {
  const startedAt = new Date(visit.startedAt);
  const endedAt = visit.endedAt ? new Date(visit.endedAt) : null;
  return {
    id: visit.id,
    species: visit.species.flatMap(({ name, scientificName, birds, coverId }) =>
      name === null ? [] : [{ name, scientificName, birds, coverId }],
    ),
    birds: visit.birds,
    startedAt: (showTimes ? startedAt : dayOf(startedAt)).toISOString(),
    endedAt: showTimes ? (endedAt?.toISOString() ?? null) : null,
    duration: endedAt ? Math.round((endedAt.getTime() - startedAt.getTime()) / 1000) : null,
    inProgress: !endedAt,
    coverId: visit.coverId,
    coverBox: visit.coverBox,
  };
};

/** Is this visit shown by the link? Its own visit, or a visit of its site; never one without a species. */
export const shareVisit = async (share: ShareRow, visitId: number) => {
  const visit = await useDrizzle().query.visitTable.findFirst({
    where: { id: visitId },
    with: { ...visitWith, detections: { with: { camera: true, species: true } } },
  });
  if (!visit || (share.visitId !== null ? visit.id !== share.visitId : visit.siteId !== share.siteId)) return;
  // A visit left without a species is often not a bird: it stays private, unless it is the shared visit itself.
  if (share.visitId === null && !visit.species.length) return;
  return visit;
};

export const publicVisitDetail = async (
  share: ShareRow,
  visit: NonNullable<Awaited<ReturnType<typeof shareVisit>>>,
  locale: Locale = DEFAULT_LOCALE,
): Promise<PublicVisitDetail> => {
  const { latitude, longitude } = visit.site;
  const placed = latitude !== null && longitude !== null;
  const weather = placed ? weatherAt(visit.siteId, visit.startedAt) : null;
  const camera = visit.detections[0]?.camera.frigateName;
  const video =
    visit.clipSavedAt && fileExists(clipPath(visit.id))
      ? 'clip.mp4'
      : getSettings().frigateUrl && camera
        ? 'index.m3u8'
        : null;

  const full = toVisit(visit, locale);
  const { recordings, preRoll } = await visitVideo(visit);
  // Without times, every moment is moved by as much as the visit's start is.
  const shift = share.showTimes ? 0 : dayOf(visit.startedAt).getTime() - visit.startedAt.getTime();
  const moved = (at: string | null) => at && new Date(Date.parse(at) + shift).toISOString();

  return {
    ...toPublicVisit(full, share.showTimes),
    // Only the species named, and nothing of what the model or a review made of them.
    timeline: {
      startedAt: moved(full.startedAt)!,
      endedAt: moved(full.endedAt),
      identifying: false,
      species: full.species
        .filter(item => item.id !== null)
        .map(item => ({ ...item, score: null, sure: true, reviewed: false, toReview: false })),
      detections: toVisitDetections(visit.detections, locale)
        .filter(detection => detection.speciesId !== null)
        .map(detection => ({
          ...detection,
          startedAt: moved(detection.startedAt)!,
          endedAt: moved(detection.endedAt),
          lastSeenAt: moved(detection.lastSeenAt),
          speciesScore: null,
          // Who set a species by hand is not for a shared link.
          reviewed: false,
          reviewedAt: null,
          reviewedBy: null,
          identifying: false,
        })),
      recordings: recordings.map(({ start, end }) => ({ start: start + shift, end: end + shift })),
      preRoll,
    },
    weather: weather && {
      temperature: weather.temperature,
      humidity: weather.humidity,
      windSpeed: weather.windSpeed,
      weatherCode: weather.weatherCode,
    },
    sun: placed && share.showTimes ? sunMoment(visit.startedAt, latitude, longitude) : null,
    video,
  };
};

export const publicSite = async (share: ShareRow, locale: Locale = DEFAULT_LOCALE): Promise<PublicSite | undefined> => {
  const db = useDrizzle();
  const site = await db.query.siteTable.findFirst({ where: { id: share.siteId ?? 0 } });
  if (!site) return;

  const species = listSeenSpecies(undefined, site.id, locale).map(item => ({
    id: item.id,
    name: item.name,
    scientificName: item.scientificName,
    visits: item.visits,
    lastSeen: (share.showTimes ? new Date(item.lastSeen) : dayOf(new Date(item.lastSeen))).toISOString(),
    // An image pinned by hand may come from another site: only this site's images are shown.
    coverId: speciesImages(item.id, 1, site.id)[0]?.detectionId ?? null,
    rarity: item.rarity,
  }));
  const visits = (await findVisits({ siteId: site.id }, locale))
    .filter(visit => visit.species.some(item => item.id !== null))
    .slice(0, SHARED_VISITS)
    .map(visit => toPublicVisit(visit, share.showTimes));
  const totals = db
    .select({ visits: count(), first: min(visitTable.startedAt) })
    .from(visitTable)
    .where(eq(visitTable.siteId, site.id))
    .get();
  const cameras = await db.query.cameraTable.findMany({ where: { siteId: site.id }, columns: { id: true } });

  return {
    name: site.name,
    type: site.type,
    species,
    visits,
    totals: {
      visits: totals?.visits ?? 0,
      species: species.length,
      firstVisitAt: totals?.first ? dayOf(new Date(totals.first)).toISOString() : null,
    },
    live: share.showLive && cameras.length > 0 && !!getSettings().frigateUrl,
  };
};

/** The page a link opens, or `undefined` when what it shared no longer exists. */
export const publicShare = async (
  share: ShareRow,
  locale: Locale = DEFAULT_LOCALE,
): Promise<PublicShare | undefined> => {
  const common = { placeLabel: share.placeLabel, showTimes: share.showTimes };
  if (share.visitId !== null) {
    const visit = await shareVisit(share, share.visitId);
    return (
      visit && { ...common, kind: 'visit', site: visit.site.name, visit: await publicVisitDetail(share, visit, locale) }
    );
  }
  const site = await publicSite(share, locale);
  return site && { ...common, kind: 'site', site };
};

/** A detection shown by the link: one of its visit, or of a visit of its site. */
export const shareDetection = async (share: ShareRow, detectionId: string) => {
  const detection = await useDrizzle().query.detectionTable.findFirst({
    where: { id: detectionId, dismissedAt: { isNull: true } },
    with: { camera: true, visit: { with: { species: true } } },
  });
  if (!detection?.visit) return;
  if (share.visitId !== null) return detection.visitId === share.visitId ? detection : undefined;
  return detection.camera.siteId === share.siteId && detection.visit.species.length ? detection : undefined;
};

/** The camera whose current image a site's link shows, if it shows one. */
export const shareCamera = async (share: ShareRow) => {
  if (!share.showLive || share.siteId === null) return;
  return useDrizzle().query.cameraTable.findFirst({ where: { siteId: share.siteId }, orderBy: { id: 'asc' } });
};

/**
 * Makes the image of a link's preview ahead (`sharePreviewImage`), while Frigate still has the recording to make it
 * from: ready when the link is pasted, for platforms that do not wait long.
 */
export const prepareSharePreview = async (share: ShareRow) => {
  const page = await publicShare(share);
  const id = page && previewImageId(page);
  const detection = id && (await shareDetection(share, id));
  if (detection) await sharePreviewImage(detection);
};
