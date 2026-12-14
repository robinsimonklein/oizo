import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectionTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { detectionImagePath } from '../../server/utils/media-store';
import { photoScore, scoreCopiedPhotos } from '../../server/utils/photo-score';
import { detection, emptyDatabase } from '../helpers';

// A detailed image in color, as a sharp bird would be.
const detailed = (side = 480) =>
  sharp({
    create: {
      width: side,
      height: side,
      channels: 3,
      background: '#7a6a50',
      noise: { type: 'gaussian', mean: 120, sigma: 40 },
    },
  })
    .jpeg({ quality: 90 })
    .toBuffer();

describe('qualité d’une photo', () => {
  it('préfère une image nette à la même floue', async () => {
    const image = await detailed();
    const blurred = await sharp(image).blur(3).jpeg().toBuffer();
    expect(await photoScore(image)).toBeGreaterThan(await photoScore(blurred));
  });

  it('préfère un grand recadrage à un petit, agrandi pour être montré', async () => {
    const image = await detailed();
    const small = await sharp(image).resize(80).jpeg().toBuffer();
    expect(await photoScore(image)).toBeGreaterThan(await photoScore(small));
  });

  it('compte moins une image sans couleur', async () => {
    const image = await detailed();
    const grey = await sharp(image).greyscale().png().toBuffer();
    expect(await photoScore(grey)).toBeLessThan((await photoScore(image)) * 0.75);
  });
});

describe('photos déjà copiées', () => {
  beforeEach(() => emptyDatabase());

  it('note celles qui ne le sont pas encore, 0 sans recadrage lisible', async () => {
    ingestDetection(detection('1796747146.080924-net', 0, 10));
    ingestDetection(detection('1796747146.080924-sans', 20, 30));
    ingestDetection(detection('1796747146.080924-pas-copiee', 40, 50));
    const db = useDrizzle();
    db.update(detectionTable)
      .set({ mediaSavedAt: new Date() })
      .where(eq(detectionTable.id, '1796747146.080924-net'))
      .run();
    db.update(detectionTable)
      .set({ mediaSavedAt: new Date() })
      .where(eq(detectionTable.id, '1796747146.080924-sans'))
      .run();
    const path = detectionImagePath('1796747146.080924-net', 'crop.jpg')!;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await detailed());

    expect(await scoreCopiedPhotos()).toBe(2);
    const scores = Object.fromEntries(
      db
        .select()
        .from(detectionTable)
        .all()
        .map(row => [row.id, row.photoScore]),
    );
    expect(scores['1796747146.080924-net']).toBeGreaterThan(0);
    expect(scores['1796747146.080924-sans']).toBe(0);
    expect(scores['1796747146.080924-pas-copiee']).toBeNull();
    expect(await scoreCopiedPhotos()).toBe(0);
  });
});
