import type { SpeciesRarity } from './species';
import { z } from 'zod';
import { formatDate, formatList, formatPresence, formatTemperature, lowercase } from './format';
import type { Locale, Translate } from './locale';
import type { SiteType } from './site';
import { type SunMoment, sunMomentLabel } from './sun';
import { type Box, type TimelineVisit, visitSpeciesLabel } from './visit';
import { skyOf, type Weather } from './weather';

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
  /** The account that created it, if it still exists: an observer only revokes its own. */
  createdBy: string | null;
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

/** The image of a link's preview, in pixels: the 1.91:1 that Open Graph and X's large cards expect. */
export const PREVIEW_IMAGE = { width: 1200, height: 630 } as const;

/** What the preview of a link (in a messaging app, on a social network) says of the page it opens. */
export type SharePreview = {
  title: string;
  description: string;
  /** The detection whose image illustrates it (`…/detections/<id>/preview.jpg`), if any. */
  imageId: string | null;
  imageAlt: string;
};

const facts = (...items: (string | false | null | undefined)[]) => items.filter(Boolean).join(' · ');

// The species whose image illustrates a site: the most seen that has an image there.
const pictured = (site: PublicSite) => site.species.find(item => item.coverId);

/** The detection whose image illustrates a link's preview: the visit's cover, or the site's most seen species'. */
export const previewImageId = (page: PublicShare) =>
  page.kind === 'visit' ? page.visit.coverId : (pictured(page.site)?.coverId ?? null);

/**
 * A shared visit in a preview: who came, then when, where, for how long and in what weather. When is the day and
 * where the sun was, not an hour: the server would write it in its own time zone, not the site's.
 */
export const visitPreview = (
  locale: Locale,
  t: Translate,
  { visit, site, placeLabel }: { visit: PublicVisitDetail; site: string; placeLabel: string | null },
  now = new Date(),
): SharePreview => {
  const species = visitSpeciesLabel(t, items => formatList(locale, items), {
    species: visit.species,
    identifying: false,
  });
  const day = formatDate(locale, visit.startedAt, { now });
  const temperature = visit.weather?.temperature;
  const sky = skyOf(visit.weather?.weatherCode ?? null);
  const skyLabel = sky && t(`weather.sky.${sky.kind}`);

  return {
    title: species,
    description: facts(
      visit.sun ? `${day}, ${sunMomentLabel(locale, t, visit.sun)}` : day,
      placeLabel ? `${site}, ${placeLabel}` : site,
      visit.inProgress || visit.duration === null
        ? t('public.preview.inProgress')
        : t('public.preview.duration', { duration: formatPresence(locale, visit.duration * 1000) }),
      temperature != null
        ? [formatTemperature(locale, temperature), skyLabel && lowercase(locale, skyLabel)].filter(Boolean).join(', ')
        : skyLabel,
    ),
    imageId: visit.coverId,
    imageAlt: t('public.preview.imageAlt', { species, site }),
  };
};

/**
 * A shared site in a preview: what it is and where, how many visits and species since when, the species seen most, and
 * whether its camera can be watched. Its image is the best one of the most seen species that has one there.
 */
export const sitePreview = (
  locale: Locale,
  t: Translate,
  { site, placeLabel }: { site: PublicSite; placeLabel: string | null },
  now = new Date(),
): SharePreview => {
  const { visits, species, firstVisitAt } = site.totals;
  const seenMost = site.species.slice(0, 3).map(item => item.name);
  const image = pictured(site);
  // Its type, unless its name already says it ("Garden feeder").
  const type = t(`sites.types.${site.type}`);
  const named = site.name.toLocaleLowerCase().includes(type.toLocaleLowerCase());

  return {
    title: site.name,
    description: facts(
      [!named && type, placeLabel].filter(Boolean).join(', '),
      visits > 0 &&
        firstVisitAt &&
        t('public.preview.totals', {
          visits: t('summary.visits', { count: visits }),
          species: t('summary.species', { count: species }),
          day: formatDate(locale, firstVisitAt, { weekday: false, now }),
        }),
      seenMost.length > 0 && t('public.preview.seenMost', { species: formatList(locale, seenMost) }),
      site.live && t('share.live'),
    ),
    imageId: image?.coverId ?? null,
    imageAlt: image ? t('public.preview.imageAlt', { species: image.name, site: site.name }) : site.name,
  };
};
