import { beforeEach, describe, expect, it } from 'vitest';
import { detectionTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { checkStorage } from '../../server/utils/storage-check';
import { detection, emptyDatabase } from '../helpers';

beforeEach(() => {
  emptyDatabase();
  ingestDetection(detection('1796747146.080924-absente', 0, 10));
});

describe('diagnostic du stockage', () => {
  it('ne signale rien tant qu’aucun média n’a été copié', () => {
    expect(checkStorage().problems).toEqual([]);
  });

  it('signale des images copiées qui manquent dans le dossier (chemin changé)', () => {
    useDrizzle().update(detectionTable).set({ mediaSavedAt: new Date() }).run();

    const { problems, media } = checkStorage();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('OIZO_MEDIA_DIR');
    expect(problems[0]).toContain(media);
  });

  it('says apart that the model that identified past birds is gone', () => {
    expect(checkStorage().modelLost).toBeNull();
    useDrizzle().update(detectionTable).set({ identifiedAt: new Date() }).run();

    const { problems, modelLost, cache } = checkStorage();
    expect(problems).toEqual([]);
    expect(modelLost).toContain(cache);
  });
});
