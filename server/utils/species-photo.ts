import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { SpeciesPhoto } from '../../shared/utils/species';
import photos from '../database/photos.json';
import { cacheDir } from './dirs';

// Wikimedia asks for a User-Agent that says who is calling (https://meta.wikimedia.org/wiki/User-Agent_policy).
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';

/**
 * The two sizes kept: a square for lists (shown at 40 px, sharp up to 3×), and the whole photo to look at closely. 500
 * px is one of the widths Wikimedia keeps ready (https://www.mediawiki.org/wiki/Common_thumbnail_sizes).
 */
export const PHOTO_SIZES = ['small', 'large'] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];
const SOURCE_WIDTH = 500;

type Entry = { file: string; author: string | null; license: string | null; licenseUrl: string | null };
const PHOTOS = photos as Record<string, Entry>;

/**
 * The reference photo of a species, chosen once for all installations (`scripts/species-photos.mjs`): a photo from
 * Wikimedia Commons, with what its license asks to show.
 */
export const speciesPhoto = (scientificName: string | null): SpeciesPhoto | null => {
  const entry = scientificName ? PHOTOS[scientificName] : undefined;
  if (!entry) return null;
  return {
    author: entry.author,
    license: entry.license,
    licenseUrl: entry.licenseUrl,
    source: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(entry.file.replaceAll(' ', '_'))}`,
  };
};

// The file name says which photo: another choice of photo gives other files.
const photoPath = (file: string, size: PhotoSize) =>
  join(cacheDir(), 'species-photos', `${createHash('sha1').update(file).digest('hex').slice(0, 16)}-${size}.webp`);

// One download at a time per photo, three at most together (a list asks for many at once the first time), and a
// failure is not tried again for an hour.
const pending = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
const RETRY_AFTER = 60 * 60 * 1000;
const MAX_DOWNLOADS = 3;
let running = 0;
const queue: (() => void)[] = [];
const slot = async () => {
  if (running >= MAX_DOWNLOADS) await new Promise<void>(resolve => queue.push(resolve));
  running++;
};
const release = () => {
  running--;
  queue.shift()?.();
};

const download = async (file: string) => {
  await slot();
  try {
    const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${SOURCE_WIDTH}`;
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Wikimedia Commons answered ${response.status}`);
    const source = Buffer.from(await response.arrayBuffer());
    await mkdir(join(cacheDir(), 'species-photos'), { recursive: true });
    const outputs: Record<PhotoSize, Promise<Buffer>> = {
      // The square keeps the most striking part of the photo, the bird almost always.
      small: sharp(source)
        .rotate()
        .resize(120, 120, { fit: 'cover', position: 'attention' })
        .webp({ quality: 78 })
        .toBuffer(),
      large: sharp(source)
        .rotate()
        .resize({ width: SOURCE_WIDTH, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer(),
    };
    for (const size of PHOTO_SIZES) {
      // Written aside then renamed: a file that is there is whole.
      const path = photoPath(file, size);
      await writeFile(`${path}.tmp`, await outputs[size]);
      await rename(`${path}.tmp`, path);
    }
  } finally {
    release();
  }
};

/** Whether the species' photo is still to download: neither on disk, nor given up on for now. */
export const speciesPhotoMissing = (scientificName: string | null, size: PhotoSize) => {
  const entry = scientificName ? PHOTOS[scientificName] : undefined;
  return (
    !!entry && !existsSync(photoPath(entry.file, size)) && Date.now() - (failedAt.get(entry.file) ?? 0) >= RETRY_AFTER
  );
};

/**
 * Where the species' photo is on disk, downloaded from Commons the first time it is asked for, then kept in the cache;
 * `null` for a species without a photo, or when Commons cannot be reached (the interface then shows an icon).
 */
export const speciesPhotoFile = async (scientificName: string | null, size: PhotoSize): Promise<string | null> => {
  const entry = scientificName ? PHOTOS[scientificName] : undefined;
  if (!entry) return null;
  const path = photoPath(entry.file, size);
  if (existsSync(path)) return path;
  if (Date.now() - (failedAt.get(entry.file) ?? 0) < RETRY_AFTER) return null;

  let task = pending.get(entry.file);
  if (!task) {
    task = download(entry.file).finally(() => pending.delete(entry.file));
    pending.set(entry.file, task);
  }
  try {
    await task;
    return path;
  } catch (error) {
    failedAt.set(entry.file, Date.now());
    console.warn(`[species-photo] ${scientificName}: ${(error as Error).message}`);
    return null;
  }
};
