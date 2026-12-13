import type { SpeciesRarity } from './species';
import { z } from 'zod';
import type { SiteType } from './site';
import type { SunMoment } from './sun';
import type { Box, TimelineVisit } from './visit';
import type { Weather } from './weather';

/** How long a new link lasts; the label of each choice is `share.expiries.<value>`. */
export const SHARE_EXPIRIES = ['never', 'day', 'week', 'month'] as const;
export type ShareExpiry = (typeof SHARE_EXPIRIES)[number];

const EXPIRY_DAYS: Record<ShareExpiry, number | null> = { never: null, day: 1, week: 7, month: 30 };

/** The end of a link created now, or `null` when it never expires. */
export const expiryDate = (expiry: ShareExpiry, now = new Date()) => {
  const days = EXPIRY_DAYS[expiry];
  return days === null ? null : new Date(now.getTime() + days * 86_400_000);
};

/** What a new link shares, and how. */
export const shareFormSchema = z
  .object({
    visitId: z.number().int().positive().optional(),
    siteId: z.number().int().positive().optional(),
    placeLabel: z.string().trim().max(80).optional(),
    showTimes: z.boolean().default(true),
    showLive: z.boolean().default(false),
    expiry: z.enum(SHARE_EXPIRIES).default('never'),
  })
  .refine(({ visitId, siteId }) => (visitId === undefined) !== (siteId === undefined));
export type ShareForm = z.input<typeof shareFormSchema>;

/** A shared link, as its owners manage it. */
export type Share = {
  id: number;
  token: string;
  kind: 'visit' | 'site';
  visitId: number | null;
  siteId: number | null;
  /** What it shares: the visit's species, or the site's name. */
  target: string;
  /** For a visit: its day (ISO date). */
  targetAt: string | null;
  placeLabel: string | null;
  showTimes: boolean;
  showLive: boolean;
  /** ISO dates. */
  expiresAt: string | null;
  createdAt: string;
  lastViewedAt: string | null;
  views: number;
  expired: boolean;
};

/** The public address of a link. */
export const sharePath = (token: string) => `/s/${token}`;

/**
 * A visit as a shared page shows it: no identifier of the instance beyond what the page needs, never coordinates.
 * Without times, `startedAt` is noon on the visit's day and `endedAt` is empty.
 */
export type PublicVisit = {
  id: number;
  /** The species named during the visit, the most seen first. */
  species: { name: string; scientificName: string | null; birds: number; coverId: string | null }[];
  birds: number;
  startedAt: string;
  endedAt: string | null;
  /** Seconds of presence. */
  duration: number | null;
  inProgress: boolean;
  coverId: string | null;
  coverBox: Box | null;
};

export type PublicVisitDetail = PublicVisit & {
  weather: Pick<Weather, 'temperature' | 'humidity' | 'windSpeed' | 'weatherCode'> | null;
  sun: SunMoment | null;
  /** Video file to ask for, if any: `clip.mp4` copied into the application, or Frigate's HLS. */
  video: 'clip.mp4' | 'index.m3u8' | null;
  /**
   * Who was there when, for the species named only. Without times, its moments are moved to noon like `startedAt`:
   * only how long after the start each bird came is left.
   */
  timeline: TimelineVisit;
};

export type PublicSpecies = {
  id: number;
  name: string;
  scientificName: string | null;
  visits: number;
  lastSeen: string;
  coverId: string | null;
  /** How common it is over the year in the site's sector. */
  rarity: SpeciesRarity | null;
};

export type PublicSite = {
  name: string;
  type: SiteType;
  species: PublicSpecies[];
  visits: PublicVisit[];
  totals: { visits: number; species: number; firstVisitAt: string | null };
  /** The camera's current image can be asked for. */
  live: boolean;
};

/** A shared page: one visit, or a site. */
export type PublicShare = { placeLabel: string | null; showTimes: boolean } & (
  { kind: 'visit'; site: string; visit: PublicVisitDetail } | { kind: 'site'; site: PublicSite }
);
