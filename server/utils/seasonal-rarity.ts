import { and, count, eq, inArray } from 'drizzle-orm';
import type { MonthPresence, RarityLevel, SpeciesRarity, VisitRarity } from '../../shared/utils/species';
import { siteSpeciesTable, siteTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';

// How common a species is in the sector of a site, from the bird observations GBIF holds within 25 km
// (`site-species.ts`): its share of them over the year, or in a month. Always measured around one site's position: two
// sites can be on different continents. Measured on the Grenoble area (some 13,000 observations a month): the garden
// birds weigh from 1 to 9 %, a Brambling in December 2 %, a Serin 0.09 %, a Ring Ouzel 0.008 %.

/** From this share of the observations, a species is common in the sector. */
export const COMMON_SHARE = 0.005;
/** Below this one, rare. */
export const RARE_SHARE = 0.0005;
/** Fewer bird observations than this in a month tell nothing reliable. */
export const MIN_MONTH_TOTAL = 200;

const ORDER: RarityLevel[] = ['common', 'uncommon', 'rare'];

export const rarityLevel = (share: number): RarityLevel =>
  share >= COMMON_SHARE ? 'common' : share >= RARE_SHARE ? 'uncommon' : 'rare';

/** The months whose observations tell about this date, with their weights: its own, and the nearest one. */
export const monthWeights = (at: Date) => {
  const month = at.getMonth();
  const start = new Date(at.getFullYear(), month, 1).getTime();
  const end = new Date(at.getFullYear(), month + 1, 1).getTime();
  // Where the date stands in its month, from 0 to 1: the middle belongs to the month alone.
  const position = (at.getTime() - start) / (end - start);
  const other = position < 0.5 ? (month + 11) % 12 : (month + 1) % 12;
  const weight = Math.abs(position - 0.5);
  return [
    { month, weight: 1 - weight },
    { month: other, weight },
  ];
};

/** A species' share of a month's bird observations, or nothing if GBIF has too few there. */
const monthShare = (months: number[] | null, totals: number[], month: number) =>
  (totals[month] ?? 0) < MIN_MONTH_TOTAL ? null : (months?.[month] ?? 0) / totals[month]!;

/**
 * A species' share of the bird observations at this date, blended with the nearest month so that the 30th and the 1st
 * do not differ; nothing if GBIF has too few that month.
 */
export const seasonalShare = (months: number[] | null, totals: number[], at: Date) => {
  const [own, other] = monthWeights(at);
  const ownShare = monthShare(months, totals, own!.month);
  if (ownShare === null) return null;
  // A neighboring month without enough observations leaves the date to its own.
  const otherShare = monthShare(months, totals, other!.month);
  return otherShare === null ? ownShare : own!.weight * ownShare + other!.weight * otherShare;
};

/** A species' share of the year's bird observations, or nothing if GBIF has too few. */
export const yearlyShare = (months: number[] | null, totals: number[]) => {
  const total = totals.reduce((sum, value) => sum + value, 0);
  if (total < MIN_MONTH_TOTAL * 12) return null;
  return (months ?? []).reduce((sum, value) => sum + value, 0) / total;
};

/** What GBIF said around a site, month by month: every bird observation, and those of each species. */
const siteCounts = (siteId: number) => {
  const db = useDrizzle();
  const totals = db
    .select({ totals: siteTable.monthTotals })
    .from(siteTable)
    .where(eq(siteTable.id, siteId))
    .get()?.totals;
  if (!totals) return null;
  const months = new Map(
    db
      .select({ speciesId: siteSpeciesTable.speciesId, months: siteSpeciesTable.months })
      .from(siteSpeciesTable)
      .where(eq(siteSpeciesTable.siteId, siteId))
      .all()
      .map(row => [row.speciesId, row.months]),
  );
  // A species GBIF never saw around the site counts as nothing: rare.
  return { totals, of: (speciesId: number) => months.get(speciesId) ?? null };
};

/**
 * How common each of these species is in the site's sector at this date, and whether it is only so out of its season
 * (common over the year). Empty if GBIF has not said yet.
 */
export const visitRarity = (siteId: number, at: Date, speciesIds: number[]) => {
  const result = new Map<number, VisitRarity>();
  const counts = speciesIds.length ? siteCounts(siteId) : null;
  if (!counts) return result;

  for (const id of speciesIds) {
    const months = counts.of(id);
    const share = seasonalShare(months, counts.totals, at);
    if (share === null) continue;
    const yearly = yearlyShare(months, counts.totals);
    const level = rarityLevel(share);
    result.set(id, {
      level,
      share,
      outOfSeason: level !== 'common' && yearly !== null && rarityLevel(yearly) === 'common',
    });
  }
  return result;
};

/** A species' presence in the site's sector, month by month (January first). */
export const monthlyPresence = (siteId: number, speciesId: number): MonthPresence[] | null => {
  const counts = siteCounts(siteId);
  if (!counts) return null;
  const months = counts.of(speciesId);
  return counts.totals.map((_, month) => {
    const share = monthShare(months, counts.totals, month);
    return share === null ? null : { share, level: rarityLevel(share) };
  });
};

/**
 * How common each species is over the year in the sector of the sites where it came (on one site, or on all). Each site
 * is measured around its own position, and a species keeps the site where it is the least rare: it is not rare for the
 * person who sees it often elsewhere. `siteId` is that site, for its monthly presence.
 */
export const seenSpeciesRarity = (siteId?: number, speciesId?: number) => {
  const db = useDrizzle();
  const seen = db
    .select({ speciesId: visitSpeciesTable.speciesId, siteId: visitTable.siteId, visits: count(visitTable.id) })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(
      and(
        siteId === undefined ? undefined : eq(visitTable.siteId, siteId),
        speciesId === undefined ? undefined : eq(visitSpeciesTable.speciesId, speciesId),
      ),
    )
    .groupBy(visitSpeciesTable.speciesId, visitTable.siteId)
    .all();

  const sites = new Map(
    [...new Set(seen.map(row => row.siteId))].flatMap(id => {
      const counts = siteCounts(id);
      return counts ? [[id, counts] as const] : [];
    }),
  );
  const result = new Map<number, SpeciesRarity & { siteId: number; visits: number }>();
  if (!sites.size) return result;
  // The same species on several sites: its least rare one, the most visited one at equal level.
  for (const row of seen) {
    const counts = sites.get(row.siteId);
    const share = counts && yearlyShare(counts.of(row.speciesId), counts.totals);
    if (share === null || share === undefined) continue;
    const candidate = { level: rarityLevel(share), share, siteId: row.siteId, visits: row.visits };
    const kept = result.get(row.speciesId);
    const rank = (item: { level: RarityLevel }) => ORDER.indexOf(item.level);
    if (!kept || rank(candidate) < rank(kept) || (rank(candidate) === rank(kept) && candidate.visits > kept.visits)) {
      result.set(row.speciesId, candidate);
    }
  }
  return result;
};

/** Names of the placed sites, to say whose sector a presence is about. */
export const siteNames = (ids: number[]) =>
  new Map(
    ids.length
      ? useDrizzle()
          .select({ id: siteTable.id, name: siteTable.name })
          .from(siteTable)
          .where(inArray(siteTable.id, ids))
          .all()
          .map(row => [row.id, row.name])
      : [],
  );
