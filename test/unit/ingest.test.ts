import { beforeEach, describe, expect, it } from 'vitest';
import { cameraTable, detectionTable, siteTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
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
