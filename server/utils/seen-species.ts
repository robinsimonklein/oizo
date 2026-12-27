import { and, count, desc, eq, gte, isNotNull, max, min, or, sum } from 'drizzle-orm';
import { DEFAULT_LOCALE, type Locale } from '../../shared/utils/locale';
import { periodStart } from '../../shared/utils/stats';
import type { SeenSpecies, SpeciesDetail, SpeciesHabits, SpeciesRarity } from '../../shared/utils/species';
import { sunDay } from '../../shared/utils/sun';
import { precipitationOf } from '../../shared/utils/weather';
import { weatherAt } from './weather';
import { getSettings } from './settings';
import { detectionTable, siteTable, speciesTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { nameColumn } from './species';
import { hasRange } from './species-range';
import { speciesSounds } from './species-sound';
import { monthlyPresence, seenSpeciesRarity, siteNames } from './seasonal-rarity';

const GALLERY_SIZE = 12;

/**
 * A species' images, best first: those of birds surely of the species (set by hand, or recognized above the threshold),
 * then the others, each from the best photo to the worst (`photo-score.ts`), then from the best recognized to the least.
 */
export const speciesImages = (speciesId: number, limit: number, siteId?: number) =>
  useDrizzle()
    .select({ detectionId: detectionTable.id, visitId: detectionTable.visitId })
    .from(detectionTable)
    .innerJoin(visitTable, eq(detectionTable.visitId, visitTable.id))
    .where(
      and(
        eq(detectionTable.speciesId, speciesId),
        siteId === undefined ? undefined : eq(visitTable.siteId, siteId),
        eq(detectionTable.hasSnapshot, true),
      ),
    )
    .orderBy(
      desc(or(isNotNull(detectionTable.reviewedAt), gte(detectionTable.speciesScore, getSettings().sureSpeciesScore))!),
      // A crop not scored yet comes after the others (SQLite puts empty values last when descending).
      desc(detectionTable.photoScore),
      desc(detectionTable.speciesScore),
      desc(detectionTable.score),
    )
    .limit(limit)
    .all() as SpeciesDetail['gallery'];

const pinnedImage = (detectionId: string) =>
  useDrizzle()
    .select({ detectionId: detectionTable.id, visitId: detectionTable.visitId })
    .from(detectionTable)
    .where(eq(detectionTable.id, detectionId))
    .get() as SpeciesDetail['gallery'][number] | undefined;

/** A species' image: the pinned one if it still exists, otherwise its best (`speciesImages`). */
export const coverOf = (speciesId: number, siteId?: number) => {
  const db = useDrizzle();
  const pinned = db
    .select({ id: detectionTable.id })
    .from(speciesTable)
    .innerJoin(detectionTable, eq(detectionTable.id, speciesTable.coverDetectionId))
    .where(eq(speciesTable.id, speciesId))
    .get();
  return pinned?.id ?? speciesImages(speciesId, 1, siteId)[0]?.detectionId ?? null;
};

/** The species that have at least one visit in their name, on a site or on all. */
export const listSeenSpecies = (
  speciesId?: number,
  siteId?: number,
  locale: Locale = DEFAULT_LOCALE,
): SeenSpecies[] => {
  const rarity = seenSpeciesRarity(siteId, speciesId);
  return useDrizzle()
    .select({
      id: speciesTable.id,
      name: nameColumn(locale),
      scientificName: speciesTable.scientificName,
      visits: count(visitTable.id),
      firstSeen: min(visitTable.startedAt),
      lastSeen: max(visitTable.startedAt),
      bestScore: max(visitSpeciesTable.score),
      reviewed: sum(visitSpeciesTable.reviewed),
    })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .innerJoin(speciesTable, eq(visitSpeciesTable.speciesId, speciesTable.id))
    .where(
      and(
        speciesId === undefined ? undefined : eq(speciesTable.id, speciesId),
        siteId === undefined ? undefined : eq(visitTable.siteId, siteId),
      ),
    )
    .groupBy(speciesTable.id)
    .orderBy(desc(count(visitTable.id)), nameColumn(locale))
    .all()
    .map(({ firstSeen, lastSeen, bestScore, reviewed, ...species }) => ({
      ...species,
      firstSeen: new Date(firstSeen!).toISOString(),
      lastSeen: new Date(lastSeen!).toISOString(),
      sure: Number(reviewed) > 0 || Number(bestScore) >= getSettings().sureSpeciesScore,
      coverId: coverOf(species.id, siteId),
      rarity: rarityOf(rarity.get(species.id)),
    }));
};

const rarityOf = (value?: SpeciesRarity) => (value ? { level: value.level, share: value.share } : null);

export const findSeenSpecies = (
  speciesId: number,
  siteId?: number,
  locale: Locale = DEFAULT_LOCALE,
): SpeciesDetail | undefined => {
  const [species] = listSeenSpecies(speciesId, siteId, locale);
  if (!species) return;
  // Its monthly presence around the site its rarity comes from, named if it came to several placed sites.
  const rarity = seenSpeciesRarity(siteId, speciesId);
  const reference = rarity.get(speciesId);
  const months = reference && monthlyPresence(reference.siteId, speciesId);
  const placedSites = new Set(
    useDrizzle()
      .selectDistinct({ siteId: visitTable.siteId })
      .from(visitSpeciesTable)
      .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
      .innerJoin(siteTable, eq(visitTable.siteId, siteTable.id))
      .where(and(eq(visitSpeciesTable.speciesId, speciesId), isNotNull(siteTable.monthTotals)))
      .all()
      .map(row => row.siteId),
  );

  const history = useDrizzle()
    .select({ startedAt: visitTable.startedAt, endedAt: visitTable.endedAt })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(
      and(eq(visitSpeciesTable.speciesId, speciesId), siteId === undefined ? undefined : eq(visitTable.siteId, siteId)),
    )
    .orderBy(visitTable.startedAt)
    .all()
    .map(({ startedAt, endedAt }) => ({
      startedAt: startedAt.toISOString(),
      endedAt: endedAt?.toISOString() ?? null,
    }));

  const pinnedId =
    useDrizzle()
      .select({ id: speciesTable.coverDetectionId })
      .from(speciesTable)
      .where(eq(speciesTable.id, speciesId))
      .get()?.id ?? null;
  const gallery = speciesImages(speciesId, GALLERY_SIZE, siteId);
  // The pinned image stays in the gallery, even if it is no longer among the best.
  const pinned = pinnedId && !gallery.some(image => image.detectionId === pinnedId) ? pinnedImage(pinnedId) : null;
  return {
    ...species,
    history,
    gallery: pinned ? [pinned, ...gallery] : gallery,
    pinnedId: pinned || gallery.some(image => image.detectionId === pinnedId) ? pinnedId : null,
    presence: months
      ? {
          site:
            siteId === undefined && placedSites.size > 1
              ? (siteNames([reference.siteId]).get(reference.siteId) ?? null)
              : null,
          months,
        }
      : null,
    sounds: speciesSounds(species.scientificName, `/api/species/${speciesId}/sounds`),
    hasRange: hasRange(species.scientificName),
  };
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
};

/** A species' habits at home: time relative to the sun, group size, season, weather. */
export const speciesHabits = async (speciesId: number, siteId?: number, now = new Date()): Promise<SpeciesHabits> => {
  const visits = await useDrizzle().query.visitTable.findMany({
    where: { species: { speciesId }, ...(siteId && { siteId }) },
    orderBy: { startedAt: 'asc' },
    with: { site: true, species: { where: { speciesId } } },
  });

  // The first pass of each day, relative to sunrise.
  const firstOfDay = new Map<string, (typeof visits)[number]>();
  for (const visit of visits) {
    const key = `${visit.siteId}:${visit.startedAt.toDateString()}`;
    if (!firstOfDay.has(key)) firstOfDay.set(key, visit);
  }
  const gaps = [...firstOfDay.values()].flatMap(({ site, startedAt }) => {
    if (site.latitude === null || site.longitude === null) return [];
    const day = sunDay(startedAt, site.latitude, site.longitude);
    return day ? [Math.round((startedAt.getTime() - day.sunrise.getTime()) / 60_000)] : [];
  });

  const birds = visits.map(visit => visit.species[0]?.birds ?? 0);
  const season = visits.filter(visit => visit.startedAt >= periodStart('season', now));
  const weather = visits.flatMap(visit => {
    const hour = weatherAt(visit.siteId, visit.startedAt);
    return hour ? [hour] : [];
  });
  const temperatures = weather.flatMap(hour => (hour.temperature === null ? [] : [hour.temperature]));

  return {
    afterSunrise: median(gaps),
    averageBirds: birds.length ? birds.reduce((sum, value) => sum + value, 0) / birds.length : 0,
    maxBirds: Math.max(0, ...birds),
    seasonFirst: season[0]?.startedAt.toISOString() ?? null,
    seasonLast: season.at(-1)?.startedAt.toISOString() ?? null,
    temperature: temperatures.length
      ? {
          min: Math.min(...temperatures),
          max: Math.max(...temperatures),
          average: temperatures.reduce((sum, value) => sum + value, 0) / temperatures.length,
        }
      : null,
    wetShare: weather.length ? weather.filter(hour => precipitationOf(hour) !== 'dry').length / weather.length : null,
  };
};
