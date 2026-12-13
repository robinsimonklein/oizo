import { and, count, eq, inArray } from 'drizzle-orm';
import { lessRare, monthShare, rarityAt, rarityLevel, yearlyShare } from '../../shared/utils/rarity';
import type { MonthPresence, SpeciesRarity, VisitRarity } from '../../shared/utils/species';
import type { StatsSector } from '../../shared/utils/stats';
import { siteSpeciesTable, siteTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';

// How common species are in the sector of the sites, from what GBIF said around each of them (`site-species.ts`); the
// measure itself is in `shared/utils/rarity.ts`.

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
    const rarity = rarityAt(counts.of(id), counts.totals, at);
    if (rarity) result.set(id, rarity);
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
    if (!kept || lessRare(candidate, kept) < 0 || (lessRare(candidate, kept) === 0 && candidate.visits > kept.visits)) {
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

/** What GBIF said around these sites about these species, for the browser to judge a day (`StatsData.sectors`). */
export const sectorCounts = (siteIds: number[], speciesIds: number[]): StatsSector[] =>
  [...new Set(siteIds)].flatMap(siteId => {
    const counts = siteCounts(siteId);
    if (!counts) return [];
    const species: Record<number, number[]> = {};
    for (const id of speciesIds) {
      const months = counts.of(id);
      if (months) species[id] = months;
    }
    return [{ siteId, totals: counts.totals, species }];
  });
