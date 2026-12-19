import type { RarityLevel, VisitRarity } from './species';

// How common a species is in the sector of a site, from the bird observations GBIF holds within 25 km
// (`server/utils/site-species.ts`): its share of them over the year, or at a date. Always measured around one site's
// position, since two sites can be on different continents. Pure, so that the server and the browser judge alike.
// Measured on the Grenoble area (some 13,000 observations a month): the garden birds weigh from 1 to 9 %, a Brambling
// in December 2 %, a Serin 0.09 %, a Ring Ouzel 0.008 %.

/** From this share of the observations, a species is common in the sector. */
export const COMMON_SHARE = 0.005;
/** Below this one, rare. */
export const RARE_SHARE = 0.0005;
/** Fewer bird observations than this in a month tell nothing reliable. */
export const MIN_MONTH_TOTAL = 200;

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
export const monthShare = (months: number[] | null, totals: number[], month: number) =>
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

const ORDER: RarityLevel[] = ['common', 'uncommon', 'rare'];

/** Sorts from the least rare: negative if `a` is more common than `b`. */
export const lessRare = (a: { level: RarityLevel }, b: { level: RarityLevel }) =>
  ORDER.indexOf(a.level) - ORDER.indexOf(b.level);

/**
 * How common a species is in a site's sector at this date, and whether it is only so out of its season (common over
 * the year); nothing if GBIF has too few observations then.
 */
export const rarityAt = (months: number[] | null, totals: number[], at: Date): VisitRarity | null => {
  const share = seasonalShare(months, totals, at);
  if (share === null) return null;
  const yearly = yearlyShare(months, totals);
  const level = rarityLevel(share);
  return { level, share, outOfSeason: level !== 'common' && yearly !== null && rarityLevel(yearly) === 'common' };
};
