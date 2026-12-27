#!/usr/bin/env node
// Finds, for each species of the catalog (`server/database/species.json`), its identifier at iNaturalist when a range is
// published for it (iNaturalist Open Range Map Dataset), and writes them to `server/database/ranges.json`. The
// application downloads a range the first time it is shown (`server/utils/species-range.ts`). Takes a minute or two:
//   node scripts/species-ranges.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application; species ranges script)';
const database = name => new URL(`../server/database/${name}`, import.meta.url);
const names = JSON.parse(readFileSync(database('species.json'), 'utf8'))
  .map(species => species.scientific)
  .filter(Boolean);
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
  const url = `https://inaturalist-open-data.s3.amazonaws.com/geomodel/geojsons/latest/${taxon}.geojson`;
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
const ranges = { 'Troglodytes troglodytes': 145363 };
const queue = names.filter(name => taxa.has(name));
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      if (await published(taxa.get(name))) ranges[name] = taxa.get(name);
    }
  }),
);

// Written otherwise there, and not found by a search.
const SPELLINGS = { 'Pica nuttallii': 'Pica nutalli' };
// Known there under another name, now or when the ranges were made: a species only renamed since has its range under its
// former identifier. Not one held there for the same as another species of the catalog, or split since: its range would
// be too wide.
for (const name of names.filter(name => !(name in ranges))) {
  const searched = SPELLINGS[name] ?? name;
  const results = await ask('taxa', { q: searched, taxon_id: BIRDS, rank: 'species', per_page: 10, is_active: 'any' });
  for (const taxon of results) {
    if (taxon.matched_term !== searched && taxon.name !== searched) continue;
    if (!taxon.is_active && taxon.current_synonymous_taxon_ids?.length !== 1) continue;
    if (Object.values(ranges).includes(taxon.id) || !(await published(taxon.id))) continue;
    ranges[name] = taxon.id;
    break;
  }
}

writeFileSync(database('ranges.json'), `${JSON.stringify(ranges, Object.keys(ranges).sort(), 2)}\n`);
const missing = names.filter(name => !(name in ranges));
// eslint-disable-next-line no-console -- the command's output
console.log(`${Object.keys(ranges).length} species with a range, ${missing.length} without: ${missing.join(', ')}`);
