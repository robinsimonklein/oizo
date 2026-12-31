import { and, asc, eq, gte, inArray, lt, max, min } from 'drizzle-orm';
import { standoutOf, type Standout } from '../../shared/utils/day';
import { rarityAt } from '../../shared/utils/rarity';
import { visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { sectorCounts } from './seasonal-rarity';

/**
 * The species that stand out in the visits since a moment: seen for the first time on the visit's site, back there after
 * a long absence, or rare in its sector at that date.
 */
export const findStandouts = (since: Date, siteId?: number): Standout[] => {
  const db = useDrizzle();
  const onSite = siteId === undefined ? undefined : eq(visitTable.siteId, siteId);
  const recent = db
    .select({
      visitId: visitTable.id,
      siteId: visitTable.siteId,
      speciesId: visitSpeciesTable.speciesId,
      at: visitTable.startedAt,
    })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(and(gte(visitTable.startedAt, since), onSite))
    .orderBy(asc(visitTable.startedAt))
    .all();
  if (!recent.length) return [];

  const speciesIds = [...new Set(recent.map(({ speciesId }) => speciesId))];
  const known = db
    .select({ siteId: visitTable.siteId, speciesId: visitSpeciesTable.speciesId, at: max(visitTable.startedAt) })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(and(lt(visitTable.startedAt, since), inArray(visitSpeciesTable.speciesId, speciesIds), onSite))
    .groupBy(visitTable.siteId, visitSpeciesTable.speciesId)
    .all();
  const firstVisits = new Map(
    db
      .select({ siteId: visitTable.siteId, at: min(visitTable.startedAt) })
      .from(visitTable)
      .where(onSite)
      .groupBy(visitTable.siteId)
      .all()
      .map(row => [row.siteId, row.at!]),
  );
  const sectors = new Map(
    sectorCounts(
      recent.map(row => row.siteId),
      speciesIds,
    ).map(sector => [sector.siteId, sector]),
  );

  // From visit to visit, the last time each species came on each site.
  const keyOf = (row: { siteId: number; speciesId: number }) => `${row.siteId}-${row.speciesId}`;
  const last = new Map(known.map(row => [keyOf(row), row.at]));
  return recent.flatMap(row => {
    const previous = last.get(keyOf(row)) ?? null;
    last.set(keyOf(row), row.at);
    const sector = sectors.get(row.siteId);
    const rarity = sector && rarityAt(sector.species[row.speciesId] ?? null, sector.totals, row.at);
    const kind = standoutOf(row.at, previous, firstVisits.get(row.siteId)!, rarity?.level === 'rare');
    if (!kind) return [];
    return [{ visitId: row.visitId, speciesId: row.speciesId, kind, previousAt: previous?.toISOString() ?? null }];
  });
};
