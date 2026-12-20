// Measures, on an installation's own visits, what its history brings when the model hesitates between species (see
// "What the site already knows" in docs/how-it-works.md). Reads a copy of its database, and writes nothing:
//
//   node scripts/evaluate-local-prior.mjs path/to/db.sqlite
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { learnFromVisits } from '../shared/utils/local-prior.ts';

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.error('Usage: node scripts/evaluate-local-prior.mjs <copy of db.sqlite>');
  process.exit(1);
}

const db = new DatabaseSync(file, { readOnly: true });
const setting = db.prepare("select value from setting where key = 'sureSpeciesScore'").get();
// The default of `shared/utils/settings.ts` (SURE_SPECIES_SCORE).
const sure = setting ? JSON.parse(setting.value) : 0.7;

const percent = (part, total) => `${part} (${total ? Math.round((100 * part) / total) : 0} %)`;

for (const site of db.prepare('select id, name from site order by id').all()) {
  const visits = new Map(
    db
      .prepare('select id from visit where site_id = ? order by started_at, id')
      .all(site.id)
      .map(({ id }) => [id, { seen: [], judged: [] }]),
  );
  // The same choices as `server/utils/local-history.ts`.
  for (const row of db
    .prepare(
      `select vs.visit_id, vs.species_id from visit_species vs join visit v on v.id = vs.visit_id
       where v.site_id = ? and (vs.reviewed = 1 or vs.score >= ?)`,
    )
    .all(site.id, sure))
    visits.get(row.visit_id)?.seen.push(row.species_id);
  for (const row of db
    .prepare(
      `select d.visit_id, d.species_id, d.alternatives from detection d join camera c on c.id = d.camera_id
       where c.site_id = ? and d.reviewed_at is not null and d.dismissed_at is null and d.species_id is not null`,
    )
    .all(site.id)) {
    const candidates = JSON.parse(row.alternatives ?? '[]') ?? [];
    if (!candidates.length || candidates.some(({ score }) => score >= sure)) continue;
    visits.get(row.visit_id)?.judged.push({ speciesId: row.species_id, candidates });
  }

  const { judged, model, local, trust, sightings } = learnFromVisits([...visits.values()]);
  const total = [...sightings.values()].reduce((sum, value) => sum + value, 0);
  console.warn(
    [
      `${site.name}: ${visits.size} visits, ${total} certain sightings of ${sightings.size} species`,
      `  Birds set by hand after the model hesitated: ${judged}`,
      `  Right with the model alone:    ${percent(model, judged)}`,
      `  Right with the site's history: ${percent(local, judged)}`,
      `  Trust learned in the history (0 to 1): ${trust.toFixed(2)}`,
    ].join('\n'),
  );
}
