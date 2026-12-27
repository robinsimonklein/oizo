import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { consola } from 'consola';
import { z } from 'zod';
import type { SpeciesRange } from '../../shared/utils/species';
import ranges from '../database/ranges.json';
import { cacheDir } from './dirs';
import { fileExists } from './media-store';
import { drawRange } from './world-map';

const logger = consola.withTag('species-range');

const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';
/** iNaturalist's identifier of each species whose range it publishes (`scripts/species-ranges.mjs`). */
const TAXA = ranges as Record<string, number>;
const rangeUrl = (taxon: number) =>
  `https://inaturalist-open-data.s3.amazonaws.com/geomodel/geojsons/latest/${taxon}.geojson`;

const polygonSchema = z.array(z.array(z.array(z.number()).min(2)).min(4)).min(1);
const geojsonSchema = z.object({
  geometry: z.discriminatedUnion('type', [
    z.object({ type: z.literal('Polygon'), coordinates: polygonSchema }),
    z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygonSchema).min(1) }),
  ]),
});

/** Bumped when a range is drawn differently: each is then downloaded and drawn again. */
const RANGE_VERSION = 1;
const rangePath = (taxon: number) => join(cacheDir(), 'species-ranges', `${taxon}-${RANGE_VERSION}.json`);

const taxonOf = (scientificName: string | null) => (scientificName ? TAXA[scientificName] : undefined);
export const hasRange = (scientificName: string | null) => taxonOf(scientificName) !== undefined;

/** Downloads a range (a few hundred KB) and keeps what is drawn of it (some 10 KB). */
const prepare = async (taxon: number) => {
  const response = await fetch(rangeUrl(taxon), {
    headers: { 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`iNaturalist answered ${response.status}`);
  const { geometry } = geojsonSchema.parse(await response.json());
  const range = drawRange(geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);
  const path = rangePath(taxon);
  mkdirSync(join(cacheDir(), 'species-ranges'), { recursive: true });
  // Written aside then renamed: a file that is there is whole.
  writeFileSync(`${path}.tmp`, JSON.stringify(range));
  renameSync(`${path}.tmp`, path);
};

// One download at a time per species; a failure is not tried again for a minute.
const pending = new Map<number, Promise<void>>();
const failedAt = new Map<number, number>();
const RETRY_AFTER = 60_000;

/**
 * Where a species lives, downloaded the first time it is asked for, then kept in the cache; null without a range for
 * the species, or when it cannot be had (no internet access).
 */
export const speciesRange = async (scientificName: string | null): Promise<Omit<SpeciesRange, 'atSea'> | null> => {
  const taxon = taxonOf(scientificName);
  if (taxon === undefined) return null;
  const path = rangePath(taxon);
  if (!fileExists(path)) {
    if (Date.now() - (failedAt.get(taxon) ?? -Infinity) < RETRY_AFTER) return null;
    let task = pending.get(taxon);
    if (!task) {
      task = prepare(taxon).finally(() => pending.delete(taxon));
      pending.set(taxon, task);
    }
    try {
      await task;
    } catch (error) {
      failedAt.set(taxon, Date.now());
      logger.warn(`${scientificName}: ${(error as Error).message}`);
      return null;
    }
  }
  return { ...JSON.parse(readFileSync(path, 'utf8')), source: `https://www.inaturalist.org/taxa/${taxon}` };
};
