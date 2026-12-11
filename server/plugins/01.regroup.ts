import { consola } from 'consola';
import { sql } from 'drizzle-orm';
import { definePlugin } from 'nitro';
import { useDrizzle } from '../utils/drizzle';
import { regroupAllVisits } from '../utils/visits';

// Visits used to be one per species: they are now moments of activity, with their species alongside
// (`visit_species`). A visit whose birds have a species but without any species of its own was grouped the old way:
// everything is grouped again, once.
export default definePlugin(() => {
  if (import.meta.prerender) return;

  const db = useDrizzle();
  const stale = db.get(sql`
    SELECT 1 FROM visit
    WHERE NOT EXISTS (SELECT 1 FROM visit_species WHERE visit_species.visit_id = visit.id)
      AND EXISTS (SELECT 1 FROM detection WHERE detection.visit_id = visit.id AND detection.species_id IS NOT NULL)
    LIMIT 1
  `);
  if (!stale) return;

  const started = Date.now();
  db.transaction(tx => regroupAllVisits(tx));
  consola.withTag('visits').info(`Visits grouped again as moments of activity (${Date.now() - started} ms)`);
});
