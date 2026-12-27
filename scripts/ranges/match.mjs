#!/usr/bin/env node
// Finds, for each species of the catalog (`server/database/species.json`), which range of the iNaturalist Open Range Map
// Dataset to show, and writes them to `server/database/ranges.json` as `<version of the model>/<identifier>`. The
// application downloads a range the first time it is shown (`server/utils/species-range.ts`). Takes ten minutes or so:
//   node scripts/ranges/match.mjs
// Then `seasons.mjs`, which starts from these ranges.
import { readFileSync, writeFileSync } from 'node:fs';
import { around, cellArea, coverage, each, observations, publishedRange, VERSIONS } from './shared.mjs';

const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application; species ranges script)';
const database = name => new URL(`../../server/database/${name}`, import.meta.url);
const read = name => JSON.parse(readFileSync(database(name), 'utf8'));
const [species, gbif] = ['species.json', 'gbif.json'].map(read);
const englishName = new Map(species.filter(item => item.scientific).map(item => [item.scientific, item.en]));
const names = [...englishName.keys()];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** iNaturalist asks for one request a second at most. */
const ask = async (path, params) => {
  const url = `https://api.inaturalist.org/v1/${path}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    await wait(attempt * 1200);
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
    if (response.ok) return (await response.json()).results;
    if (attempt === 5) throw new Error(`${url} answered ${response.status}`);
  }
};

const published = async taxon => {
  const url = `https://inaturalist-open-data.s3.amazonaws.com/geomodel/geojsons/${VERSIONS[0]}/${taxon}.geojson`;
  const { ok, status } = await fetch(url, { method: 'HEAD', headers: { 'user-agent': USER_AGENT } });
  if (!ok && status !== 403 && status !== 404) throw new Error(`${url} answered ${status}`);
  return ok;
};

// Every bird species observed there, 500 at a time. A name given up after a split is listed too, no longer active.
const BIRDS = 3;
const taxa = new Map();
for (let page = 1; ; page++) {
  const results = await ask('observations/species_counts', { taxon_id: BIRDS, rank: 'species', per_page: 500, page });
  for (const { taxon } of results) if (taxon.is_active) taxa.set(taxon.name, taxon.id);
  if (results.length < 500) break;
}

// The range is under its former identifier, which a search does not bring up among the other wrens.
const taxonOf = { 'Troglodytes troglodytes': 145363 };
const queue = names.filter(name => taxa.has(name));
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      if (await published(taxa.get(name))) taxonOf[name] = taxa.get(name);
    }
  }),
);

// Written otherwise there, and not found by a search.
const SPELLINGS = { 'Pica nuttallii': 'Pica nutalli' };
// Known there under another name, now or when the ranges were made: a species only renamed since has its range under its
// former identifier. Not one held there for the same as another species of the catalog, or split since: its range would
// be too wide.
for (const name of names.filter(name => !(name in taxonOf))) {
  const searched = SPELLINGS[name] ?? name;
  const results = await ask('taxa', { q: searched, taxon_id: BIRDS, rank: 'species', per_page: 10, is_active: 'any' });
  for (const taxon of results) {
    if (taxon.matched_term !== searched && taxon.name !== searched) continue;
    if (!taxon.is_active && taxon.current_synonymous_taxon_ids?.length !== 1) continue;
    if (Object.values(taxonOf).includes(taxon.id) || !(await published(taxon.id))) continue;
    taxonOf[name] = taxon.id;
    break;
  }
}

// Many published ranges are wrong, in one version of the model or another: that of a species living from Europe to the
// Bering Strait often loses its main part, or gains the whole world. Each is compared with where GBIF has observations
// of the species, and the latest version that agrees is taken.
/** The share of the observations that are in the range or next to it, and its size against that of where they are. */
const compare = (polygons, seen) => {
  const covered = coverage(polygons);
  const places = new Set();
  let [total, found] = [0, 0];
  seen.forEach((count, cell) => {
    if (!count) return;
    const cells = around(cell);
    total += count;
    if (cells.some(near => covered[near] > 0)) found += count;
    for (const near of cells) places.add(near);
  });
  const size = covered.reduce((sum, share, cell) => sum + share * cellArea(cell), 0);
  return { found: found / total, size: size / [...places].reduce((sum, cell) => sum + cellArea(cell), 0) };
};
const FOUND = 0.8;
// GBIF may hold two species for one: some of the observations are then of the other.
const FOUND_AT_LEAST = 0.45;
const LARGEST = 1.2;
const versionOf = async (taxon, seen) => {
  // Never observed: nothing says that it is wrong.
  if (!seen.some(count => count > 0)) return VERSIONS[0];
  let fallback = null;
  for (const version of VERSIONS) {
    const polygons = await publishedRange(taxon, version);
    if (!polygons) continue;
    const { found, size } = compare(polygons, seen);
    if (size > LARGEST) continue;
    if (found >= FOUND) return version;
    if (version === VERSIONS[0] && found >= FOUND_AT_LEAST) fallback = version;
  }
  return fallback;
};
const ranges = {};
const wrong = [];
await each(Object.entries(taxonOf), 8, async ([name, taxon]) => {
  const key = gbif[englishName.get(name)];
  const version = key ? await versionOf(taxon, await observations(key)) : VERSIONS[0];
  if (version) ranges[name] = `${version}/${taxon}`;
  else wrong.push(name);
});

writeFileSync(database('ranges.json'), `${JSON.stringify(ranges, Object.keys(ranges).sort(), 2)}\n`);
const missing = names.filter(name => !(name in taxonOf));
// eslint-disable-next-line no-console -- the command's output
console.log(`${Object.keys(ranges).length} species with a range.
Without: ${missing.join(', ')}
Wrong in every version: ${wrong.join(', ')}`);
