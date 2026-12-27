import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { consola } from 'consola';
import { z } from 'zod';
import type { SpeciesRange } from '../../shared/utils/species';
import seasons from '../database/range-seasons.json';
import ranges from '../database/ranges.json';
import { cacheDir } from './dirs';
import { fileExists } from './media-store';
import { drawRange, drawSeasons } from './world-map';

const logger = consola.withTag('species-range');

const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';
/**
 * Which range to take for each species, as `<version of the model>/<identifier at iNaturalist>`: the latest version is
 * not always whole (`scripts/ranges/match.mjs`).
 */
const RANGES = ranges as Record<string, string>;
/** Where each migratory species is in each season (`scripts/ranges/seasons.mjs`). */
const SEASONS = seasons as Record<string, string>;
const rangeUrl = (range: string) => `https://inaturalist-open-data.s3.amazonaws.com/geomodel/geojsons/${range}.geojson`;

const polygonSchema = z.array(z.array(z.array(z.number()).min(2)).min(4)).min(1);
const geojsonSchema = z.object({
  geometry: z.discriminatedUnion('type', [
    z.object({ type: z.literal('Polygon'), coordinates: polygonSchema }),
    z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygonSchema).min(1) }),
  ]),
});

/** Bumped when a range is drawn differently: each is then downloaded and drawn again. */
const RANGE_VERSION = 3;
// Says what the drawing is made from: another choice, in a new version of the application, gives another file.
const rangePath = (name: string) => {
  const key = createHash('sha256').update(JSON.stringify([RANGE_VERSION, RANGES[name], SEASONS[name] ?? null]));
  return join(cacheDir(), 'species-ranges', `${key.digest('hex').slice(0, 16)}.json`);
};

export const hasRange = (scientificName: string | null) => !!scientificName && scientificName in RANGES;

type Drawing = Pick<SpeciesRange, 'path' | 'view' | 'seasons'>;

/** Downloads a range (a few hundred KB) and keeps what is drawn of it (some 10 to 30 KB). */
const prepare = async (name: string) => {
  const response = await fetch(rangeUrl(RANGES[name]!), {
    headers: { 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`iNaturalist answered ${response.status}`);
  const { geometry } = geojsonSchema.parse(await response.json());
  const drawing: Drawing = {
    ...drawRange(geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates),
    seasons: SEASONS[name] ? drawSeasons(SEASONS[name]) : [],
  };
  const path = rangePath(name);
  mkdirSync(join(cacheDir(), 'species-ranges'), { recursive: true });
  // Written aside then renamed: a file that is there is whole.
  writeFileSync(`${path}.tmp`, JSON.stringify(drawing));
  renameSync(`${path}.tmp`, path);
};

// One download at a time per species; a failure is not tried again for a minute.
const pending = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
const RETRY_AFTER = 60_000;

/**
 * Where a species lives, downloaded the first time it is asked for, then kept in the cache; null without a range for
 * the species, or when it cannot be had (no internet access).
 */
export const speciesRange = async (name: string | null): Promise<(Drawing & Pick<SpeciesRange, 'source'>) | null> => {
  if (!name || !hasRange(name)) return null;
  const path = rangePath(name);
  if (!fileExists(path)) {
    if (Date.now() - (failedAt.get(name) ?? -Infinity) < RETRY_AFTER) return null;
    let task = pending.get(name);
    if (!task) {
      task = prepare(name).finally(() => pending.delete(name));
      pending.set(name, task);
    }
    try {
      await task;
    } catch (error) {
      failedAt.set(name, Date.now());
      logger.warn(`${name}: ${(error as Error).message}`);
      return null;
    }
  }
  const drawing = JSON.parse(readFileSync(path, 'utf8')) as Drawing;
  return { ...drawing, source: `https://www.inaturalist.org/taxa/${RANGES[name]!.split('/')[1]}` };
};
