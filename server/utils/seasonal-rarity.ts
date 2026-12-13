import { eq } from 'drizzle-orm';
import type { RarityLevel, SpeciesRarity } from '../../shared/utils/visit';
import { siteSpeciesTable, siteTable } from '../database/schema';
import { useDrizzle } from './drizzle';

// How common a species is around a site at a time of year, as Merlin says "Likely in Grenoble today": its share of the
// bird observations GBIF holds within 25 km for that month (`site-species.ts`), blended with the nearest month so that
// the 30th and the 1st do not differ. Measured on the Grenoble area (some 13,000 observations a month): the garden
// birds weigh from 1 to 9 %, a Brambling in December 2 %, a Serin 0.09 %, a Ring Ouzel 0.008 %.

/** From this share of the month's observations, a species is common there. */
export const COMMON_SHARE = 0.005;
/** Below this one, rare. */
export const RARE_SHARE = 0.0005;
/** Fewer bird observations than this in a month tell nothing reliable. */
export const MIN_MONTH_TOTAL = 200;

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

/** A species' share of the bird observations around the site at this date, or nothing if GBIF has too few there. */
export const seasonalShare = (months: number[] | null, totals: number[], at: Date) => {
  const [own, other] = monthWeights(at);
  if ((totals[own!.month] ?? 0) < MIN_MONTH_TOTAL) return null;
  const share = ({ month }: { month: number }) => (months?.[month] ?? 0) / totals[month]!;
  // A neighboring month without enough observations leaves the date to its own.
  return (totals[other!.month] ?? 0) < MIN_MONTH_TOTAL
    ? share(own!)
    : own!.weight * share(own!) + other!.weight * share(other!);
};

export const rarityLevel = (share: number): RarityLevel =>
  share >= COMMON_SHARE ? 'common' : share >= RARE_SHARE ? 'uncommon' : 'rare';

/** How common each of these species is around the site at this date; empty if GBIF has not said yet. */
export const seasonalRarity = (siteId: number, at: Date, speciesIds: number[]) => {
  const result = new Map<number, SpeciesRarity>();
  const db = useDrizzle();
  const site = db.select({ totals: siteTable.monthTotals }).from(siteTable).where(eq(siteTable.id, siteId)).get();
  if (!site?.totals || !speciesIds.length) return result;

  const months = new Map(
    db
      .select({ speciesId: siteSpeciesTable.speciesId, months: siteSpeciesTable.months })
      .from(siteSpeciesTable)
      .where(eq(siteSpeciesTable.siteId, siteId))
      .all()
      .map(row => [row.speciesId, row.months]),
  );
  for (const id of speciesIds) {
    // A species GBIF never saw around the site counts as nothing: rare.
    const share = seasonalShare(months.get(id) ?? null, site.totals, at);
    if (share !== null) result.set(id, { level: rarityLevel(share), share });
  }
  return result;
};
