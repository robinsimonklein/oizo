import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickFormat, pickWidth, resizeMedia } from '../../server/utils/image';
import { mediaDir } from '../../server/utils/media-store';

// A 1 x 1 pixel PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('images redimensionnées', () => {
  it('ramène la largeur demandée à celles servies', () => {
    expect(pickWidth('300')).toBe(320);
    expect(pickWidth('5000')).toBe(1280);
    expect(pickWidth('-1')).toBeNull();
    expect(pickWidth(null)).toBeNull();
  });

  it('n’accepte que les formats prévus', () => {
    expect(pickFormat('webp')).toBe('webp');
    expect(pickFormat('exe')).toBeNull();
  });

  it('convertit une image du stockage sans toucher à l’original', async () => {
    const path = `${mediaDir()}/detections/179674/essai.snapshot.png`;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, PNG);

    const { data, format } = await resizeMedia('detections/179674/essai.snapshot.png', 160, 'webp');

    expect(format).toBe('webp');
    expect(data.subarray(0, 4).toString()).toBe('RIFF');
  });
});

describe('cache des images', () => {
  it('sert la même version sans la recalculer', async () => {
    const first = await resizeMedia('detections/179674/essai.snapshot.png', 320, 'webp');
    rmSync(`${mediaDir()}/detections/179674/essai.snapshot.png`);

    // The original is gone: only the cached copy can answer.
    const second = await resizeMedia('detections/179674/essai.snapshot.png', 320, 'webp');
    expect(second.data.equals(first.data)).toBe(true);
  });
});
