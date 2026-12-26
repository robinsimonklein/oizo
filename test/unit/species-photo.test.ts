import { rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import photos from '../../server/database/photos.json';
import species from '../../server/database/species.json';
import { cacheDir } from '../../server/utils/dirs';
import { speciesPhoto, speciesPhotoFile, speciesPhotoMissing } from '../../server/utils/species-photo';

const jpeg = () =>
  sharp({ create: { width: 500, height: 375, channels: 3, background: '#7a8' } })
    .jpeg()
    .toBuffer();

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(join(cacheDir(), 'species-photos'), { recursive: true, force: true });
});

describe('reference photos', () => {
  it('has a photo, with what its license asks to show, for nearly every species', () => {
    const entries = Object.entries(photos as Record<string, { file: string; license: string | null }>);
    expect(entries.length / species.length).toBeGreaterThan(0.95);
    for (const [, entry] of entries) {
      expect(entry.file).toMatch(/\.jpe?g$/i);
      expect(entry.license).toBeTruthy();
    }
    // The two tits that are hard to tell apart.
    expect(speciesPhoto('Poecile palustris')).toMatchObject({
      source: expect.stringMatching(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/),
      license: expect.any(String),
    });
    expect(speciesPhoto('Poecile montanus')).not.toBeNull();
    expect(speciesPhoto('Avis inventa')).toBeNull();
    expect(speciesPhoto(null)).toBeNull();
  });

  it('downloads a photo once, even asked for several times together, then serves it from the cache', async () => {
    const image = await jpeg();
    const fetch = vi.fn(async () => new Response(new Uint8Array(image)));
    vi.stubGlobal('fetch', fetch);

    expect(speciesPhotoMissing('Parus major', 'small')).toBe(true);
    const [small, large] = await Promise.all([
      speciesPhotoFile('Parus major', 'small'),
      speciesPhotoFile('Parus major', 'large'),
    ]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toContain('Special:FilePath/');
    expect(await sharp(small!).metadata()).toMatchObject({ format: 'webp', width: 120, height: 120 });
    expect(await sharp(large!).metadata()).toMatchObject({ format: 'webp', width: 500 });

    expect(speciesPhotoMissing('Parus major', 'small')).toBe(false);
    expect(await speciesPhotoFile('Parus major', 'small')).toBe(small);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('gives nothing when Commons does not answer, and does not ask again right away', async () => {
    const fetch = vi.fn(async () => new Response('busy', { status: 429 }));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await speciesPhotoFile('Cyanistes caeruleus', 'small')).toBeNull();
    expect(await speciesPhotoFile('Cyanistes caeruleus', 'large')).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
    expect(await speciesPhotoFile('Avis inventa', 'small')).toBeNull();
    // Nothing more to wait for, for either.
    expect(speciesPhotoMissing('Cyanistes caeruleus', 'small')).toBe(false);
    expect(speciesPhotoMissing('Avis inventa', 'small')).toBe(false);
  });
});
