import { count, eq, isNotNull } from 'drizzle-orm';
import { assignColorSlots } from '../../shared/utils/species-color';
import { speciesTable, visitSpeciesTable } from '../database/schema';
import { useDrizzle } from './drizzle';

/**
 * Gives the usual species their color, and takes it back from those without a visit left: see `assignColorSlots`.
 * Returns how many species changed.
 */
export const updateSpeciesColors = () => {
  const db = useDrizzle();
  const visits = new Map(
    db
      .select({ id: visitSpeciesTable.speciesId, visits: count() })
      .from(visitSpeciesTable)
      .groupBy(visitSpeciesTable.speciesId)
      .all()
      .map(row => [row.id, row.visits]),
  );
  const held = new Map(
    db
      .select({ id: speciesTable.id, color: speciesTable.color })
      .from(speciesTable)
      .where(isNotNull(speciesTable.color))
      .all()
      .map(row => [row.id, row.color!]),
  );
  const slots = assignColorSlots(visits, held);

  const changed = [...new Set([...held.keys(), ...slots.keys()])].filter(id => held.get(id) !== slots.get(id));
  for (const id of changed) {
    db.update(speciesTable)
      .set({ color: slots.get(id) ?? null })
      .where(eq(speciesTable.id, id))
      .run();
  }
  return changed.length;
};
