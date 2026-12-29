import { beforeEach, describe, expect, it } from 'vitest';
import { cameraTable, detectionTable, siteTable, speciesTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { parseDetection } from '../../server/utils/frigate';
import { ingestDetection } from '../../server/utils/ingest';
import { findVisits } from '../../server/utils/visit';
import { refreshVisit } from '../../server/utils/visits';
import { sameBroker } from '../../shared/utils/settings';
import { at, detection, emptyDatabase, visits } from '../helpers';

beforeEach(emptyDatabase);

describe('ingestion', () => {
  it('crée le site et la caméra à la première détection', () => {
    ingestDetection(detection('a', 0, null));

    expect(useDrizzle().select().from(siteTable).all()).toMatchObject([{ name: 'Mangeoire', type: 'feeder' }]);
    expect(useDrizzle().select().from(cameraTable).all()).toMatchObject([{ frigateName: 'mangeoire' }]);
  });

  it('complète la même détection à chaque message', async () => {
    ingestDetection(detection('a', 0, null, { score: 0.5 }));
    expect(await visits()).toMatchObject([{ detections: ['a'], endedAt: null }]);

    ingestDetection(detection('a', 0, 12, { score: 0.9 }));
    expect(useDrizzle().select().from(detectionTable).all()).toMatchObject([{ id: 'a', score: 0.9 }]);
    expect(await visits()).toMatchObject([{ detections: ['a'], startedAt: at(0), endedAt: at(12) }]);
  });

  it('regroupe les détections rapprochées et sépare les autres', async () => {
    ingestDetection(detection('a', 0, 10));
    ingestDetection(detection('b', 40, 50));
    ingestDetection(detection('c', 200, 210));

    expect(await visits()).toMatchObject([{ detections: ['a', 'b'] }, { detections: ['c'] }]);
  });

  it('réunit deux visites quand une détection arrivée en retard les relie', async () => {
    ingestDetection(detection('a', 0, 10));
    ingestDetection(detection('c', 110, 120));
    expect(await visits()).toHaveLength(2);

    ingestDetection(detection('b', 60, 70));
    expect(await visits()).toMatchObject([{ detections: ['a', 'b', 'c'] }]);
  });

  it('ne mélange pas deux sites', async () => {
    ingestDetection(detection('a', 0, 10));
    ingestDetection(detection('b', 5, 15, { camera: 'nichoir' }));

    expect(await visits()).toMatchObject([{ detections: ['a'] }, { detections: ['b'] }]);
  });
});

describe('a bird seen on a single frame', () => {
  it('counts in its visit, once its species is set by hand', async () => {
    // Frigate's last message for a bird it confirmed on the frame it left: no image, no video, and an end that comes
    // seconds later.
    const message = {
      id: '1796746347.08-abc',
      camera: 'mangeoire',
      label: 'bird',
      top_score: 0.79,
      false_positive: false,
      start_time: 1796746347.08,
      frame_time: 1796746347.08,
      end_time: 1796746348.08,
      has_snapshot: false,
      has_clip: false,
    };
    ingestDetection(parseDetection(JSON.stringify({ type: 'end', after: message }))!);
    const db = useDrizzle();
    const species = { englishName: 'Eurasian blue tit', frenchName: 'Mésange bleue' };
    const speciesId = db.insert(speciesTable).values(species).returning().get().id;
    db.update(detectionTable).set({ speciesId, reviewedAt: new Date() }).run();
    db.transaction(tx => refreshVisit(tx, tx.select().from(visitTable).get()!.id));

    const [visit] = await findVisits();
    expect(visit).toMatchObject({ birds: 1, species: [{ id: speciesId, birds: 1, reviewed: true }] });
  });
});

describe('large presence windows', () => {
  it('keeps storing detections when one window holds more than SQLite binds in a statement', async () => {
    ingestDetection(detection('first', 0, 5));
    const cameraId = useDrizzle().select().from(cameraTable).get()!.id;
    // 33,000 overlapping detections (more than the 32,766 parameters of a statement), inserted directly.
    const rows = Array.from({ length: 33_000 }, (_, index) => ({
      id: `bulk-${index}`,
      cameraId,
      startedAt: at(10),
      endedAt: at(15 + (index % 100)),
      hasSnapshot: true,
      hasClip: true,
    }));
    for (let index = 0; index < rows.length; index += 500)
      useDrizzle()
        .insert(detectionTable)
        .values(rows.slice(index, index + 500))
        .run();

    ingestDetection(detection('last', 120, 125));

    const stored = useDrizzle().select().from(detectionTable).all();
    expect(stored).toHaveLength(33_002);
    expect(new Set(stored.map(row => row.visitId)).size).toBe(1);
    expect(await visits()).toHaveLength(1);
  }, 60_000);
});

describe('broker addresses', () => {
  it('compares protocol, host and port', () => {
    expect(sameBroker('mqtt://hub:1883', 'mqtt://HUB')).toBe(true);
    expect(sameBroker('mqtt://user:pass@hub', 'mqtt://hub:1883')).toBe(true);
    expect(sameBroker('mqtt://hub', 'mqtt://attacker.local')).toBe(false);
    expect(sameBroker('mqtt://hub', 'mqtts://hub')).toBe(false);
    expect(sameBroker('mqtt://hub', 'mqtt://hub:1884')).toBe(false);
    expect(sameBroker('', '')).toBe(false);
  });
});
