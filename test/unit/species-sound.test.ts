import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sounds from '../../server/database/sounds.json';
import species from '../../server/database/species.json';
import { cacheDir } from '../../server/utils/dirs';
import { speciesSoundFile, speciesSounds } from '../../server/utils/species-sound';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const fileOf = (address: string) => address.split('/').pop()!;
// The first recording of a species, as its page asks for it.
const first = (name: string) => speciesSounds(name, '/api/species/7/sounds')[0]!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(join(cacheDir(), 'species-sounds'), { recursive: true, force: true });
});

describe('reference recordings', () => {
  it('lists only recordings of the catalog under a free license, with what it asks to show', () => {
    const names = new Set(species.map(item => item.scientific));
    for (const [name, list] of Object.entries(sounds)) {
      expect(names.has(name), name).toBe(true);
      expect(list.length).toBeGreaterThan(0);
      expect(list.length).toBeLessThanOrEqual(4);
      for (const entry of list) {
        expect(entry.license, name).toMatch(/^(CC0|CC BY(-SA)? [\d.]+|Public domain)/i);
        expect('file' in entry || ('observation' in entry && 'sound' in entry), name).toBe(true);
        expect(entry.duration, name).toBeGreaterThan(1);
        expect(entry.duration, name).toBeLessThanOrEqual(20);
      }
    }
  });

  it('has the birds of a European feeder', () => {
    for (const name of ['Cyanistes caeruleus', 'Parus major', 'Poecile palustris', 'Erithacus rubecula']) {
      expect(speciesSounds(name, '').length, name).toBeGreaterThan(0);
    }
    expect(first('Parus major')).toMatchObject({
      kind: 'song',
      audio: expect.stringMatching(/^\/api\/species\/7\/sounds\/[\da-f]{16}\.m4a$/),
      source: expect.stringMatching(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/),
    });
    expect(speciesSounds('Avis inventa', '')).toEqual([]);
    expect(speciesSounds(null, '')).toEqual([]);
  });

  it('serves nothing but the files of the species, and does not insist when the source refuses', async () => {
    const fetch = vi.fn(async () => new Response('busy', { status: 429 }));
    vi.stubGlobal('fetch', fetch);

    expect(await speciesSoundFile('Parus major', '../../db.sqlite')).toBeNull();
    expect(await speciesSoundFile('Parus major', fileOf(first('Cyanistes caeruleus').audio))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();

    expect(await speciesSoundFile('Parus major', fileOf(first('Parus major').audio))).toBeNull();
    expect(await speciesSoundFile('Parus major', fileOf(first('Parus major').spectrogram))).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.skipIf(!hasFfmpeg)('downloads a recording once, and keeps its excerpt and its spectrogram', async () => {
    const recording = execFileSync(
      'ffmpeg',
      [
        ...['-hide_banner', '-loglevel', 'error', '-f', 'lavfi'],
        ...['-i', 'sine=frequency=4000:sample_rate=24000:duration=60', '-af', 'volume=-20dB', '-f', 'wav', 'pipe:1'],
      ],
      { maxBuffer: 1024 ** 3 },
    );
    const fetch = vi.fn(async () => new Response(new Uint8Array(recording)));
    vi.stubGlobal('fetch', fetch);

    const sound = first('Cyanistes caeruleus');
    const [audio, spectrogram] = await Promise.all([
      speciesSoundFile('Cyanistes caeruleus', fileOf(sound.audio)),
      speciesSoundFile('Cyanistes caeruleus', fileOf(sound.spectrogram)),
    ]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(await sharp(spectrogram!).metadata()).toMatchObject({ format: 'webp', height: 256 });

    const { streams, format } = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', audio!], {
        encoding: 'utf8',
      }),
    );
    expect(streams).toMatchObject([{ codec_name: 'aac', channels: 1 }]);
    expect(Number(format.duration)).toBeCloseTo(sound.duration, 0);

    expect(await speciesSoundFile('Cyanistes caeruleus', fileOf(sound.audio))).toBe(audio);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
