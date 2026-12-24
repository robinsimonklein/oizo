#!/usr/bin/env node
// Chooses a reference photo for every species of the catalog (`server/database/species.json`) and writes which one,
// with its author and license, to `server/database/photos.json`. The application downloads a photo from Wikimedia
// Commons the first time it shows it, then keeps it (`server/utils/species-photo.ts`): only this list is versioned.
//
//   node scripts/species-photos.mjs [--only "Poecile palustris,Poecile montanus"]
//
// The photo is the species' image on Wikidata (P18), preferred rank first, when it is a JPEG photo of a free license
// at least 250 px wide whose name does not say it shows an egg, a nest, a specimen, a drawing or a plate. `OVERRIDES`
// replaces a bad choice by hand (or `null` to show none). Species without such a photo are left out: the interface
// then shows an icon. Without a
// suitable image on Wikidata, the lead image of the English Wikipedia article is tried, when it is on Commons.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { only: { type: 'string' } } });

// Wikimedia asks for a User-Agent that says who is calling (https://meta.wikimedia.org/wiki/User-Agent_policy).
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application; species photos script)';
const OUTPUT = new URL('../server/database/photos.json', import.meta.url);

// Chosen by hand, by scientific name: a Commons file name, or `null` for no photo.
const OVERRIDES = {
  // A silhouette in flight, a bird upside down: Wikipedia's lead images.
  'Corvus corax': 'Corvus corax clarionensis, Point Reyes National Seashore.jpg',
  'Turdus pilaris': 'Turdus pilaris EM1B9020 (34450664312).jpg',
};

// What a file name says when it is not an adult bird, alive and whole.
const NOT_A_PHOTO =
  /(MHNT|nest\b|k[üu]ken|jungv[öo]gel|\b(eggs?|ei(er)?|oeufs?|huevos?|nest|nid|nido|juv(enile)?|chicks?|pull(us|i)|skull|skeleton|specimen|museum|naturalis|mount(ed)?|stuffed|taxiderm\w*|drawing|illustration|painting|plate|lithograph\w*|naumann|gould|audubon|keulemans|map|range|sonogram|spectrogram|feathers?|track)\b)/i;
const FREE = /^(cc0|cc[ -]by(-sa)?[ -][\d.]+|public domain|pd\b|gfdl|attribution|cc-by)/i;

const species = JSON.parse(readFileSync(new URL('../server/database/species.json', import.meta.url), 'utf8'));
const previous = (() => {
  try {
    return JSON.parse(readFileSync(OUTPUT, 'utf8'));
  } catch {
    return {};
  }
})();
const only = args.only ? new Set(args.only.split(',').map(name => name.trim())) : null;
const names = species.map(item => item.scientific).filter(name => name && (!only || only.has(name)));

const get = async (url, init = {}) => {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { ...init, headers: { 'user-agent': USER_AGENT, ...init.headers } });
    if (response.ok) return response.json();
    if (attempt >= 6 || ![429, 500, 502, 503, 504].includes(response.status))
      throw new Error(`${url.origin} answered ${response.status}`);
    const wait = Number(response.headers.get('retry-after')) * 1000 || 5000 * 2 ** attempt;
    await new Promise(resolve => setTimeout(resolve, wait));
  }
};
const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// 1. The candidate images of each name on Wikidata, preferred ones first.
const candidates = new Map();
for (const chunk of chunks(names, 150)) {
  const query = `SELECT ?name ?image ?rank WHERE {
    VALUES ?name { ${chunk.map(name => JSON.stringify(name)).join(' ')} }
    ?item wdt:P225 ?name; p:P18 ?statement.
    ?statement ps:P18 ?image; wikibase:rank ?rank.
    FILTER(?rank != wikibase:DeprecatedRank)
  }`;
  const url = new URL('https://query.wikidata.org/sparql');
  url.searchParams.set('query', query);
  const { results } = await get(url, { headers: { accept: 'application/sparql-results+json' } });
  for (const row of results.bindings) {
    const file = decodeURIComponent(row.image.value.split('/Special:FilePath/').pop()).replaceAll('_', ' ');
    const preferred = row.rank.value.endsWith('PreferredRank');
    const list = candidates.get(row.name.value) ?? [];
    if (!list.some(item => item.file === file)) list.push({ file, preferred });
    candidates.set(row.name.value, list);
  }
  process.stdout.write('.');
}
for (const list of candidates.values()) list.sort((a, b) => Number(b.preferred) - Number(a.preferred));

// 2. Each candidate's type, size, author and license on Commons.
const details = new Map();
const strip = html =>
  html
    ?.replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const describe = async files => {
  for (const chunk of chunks(
    files.filter(file => !details.has(file)),
    50,
  )) {
    const url = new URL('https://commons.wikimedia.org/w/api.php');
    url.search = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      prop: 'imageinfo',
      iiprop: 'mime|size|extmetadata',
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|AttributionRequired|Credit',
      titles: chunk.map(file => `File:${file}`).join('|'),
    }).toString();
    const { query } = await get(url);
    const normalized = new Map((query.normalized ?? []).map(({ from, to }) => [to, from]));
    for (const page of query.pages) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const meta = info.extmetadata ?? {};
      const title = normalized.get(page.title) ?? page.title;
      details.set(title.replace(/^File:/, ''), {
        file: page.title.replace(/^File:/, ''),
        mime: info.mime,
        width: info.width,
        author: strip(meta.Artist?.value) || null,
        license: strip(meta.LicenseShortName?.value) || null,
        licenseUrl: meta.LicenseUrl?.value || null,
      });
    }
    process.stdout.write('+');
    // One request at a time, slowly: Commons limits clients that hurry.
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
};
await describe([
  ...new Set(
    [...candidates.values()]
      .flat()
      .map(item => item.file)
      .concat(Object.values(OVERRIDES).filter(Boolean)),
  ),
]);

// 3. The first suitable candidate of each species.
const suitable = detail =>
  detail &&
  detail.mime === 'image/jpeg' &&
  detail.width >= 250 &&
  !NOT_A_PHOTO.test(detail.file.replace(/[_.,()-]/g, ' ')) &&
  FREE.test(detail.license ?? '');
const pick = name => {
  const override = OVERRIDES[name];
  if (override === null) return null;
  if (override) return details.get(override) ?? null;
  return (candidates.get(name) ?? []).map(item => details.get(item.file)).find(suitable) ?? null;
};

// 4. Without one, the lead image of the English Wikipedia article, when it comes from Commons.
const lacking = names.filter(name => !pick(name) && OVERRIDES[name] === undefined);
const articles = new Map();
for (const chunk of chunks(lacking, 150)) {
  const query = `SELECT ?name ?article WHERE {
    VALUES ?name { ${chunk.map(name => JSON.stringify(name)).join(' ')} }
    ?item wdt:P225 ?name. ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>.
  }`;
  const url = new URL('https://query.wikidata.org/sparql');
  url.searchParams.set('query', query);
  const { results } = await get(url, { headers: { accept: 'application/sparql-results+json' } });
  for (const row of results.bindings)
    articles.set(decodeURIComponent(row.article.value.split('/wiki/').pop()).replaceAll('_', ' '), row.name.value);
}
const leads = [];
for (const chunk of chunks([...articles.keys()], 50)) {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'pageimages',
    piprop: 'name',
    titles: chunk.join('|'),
  }).toString();
  const { query } = await get(url);
  const normalized = new Map((query.normalized ?? []).map(({ from, to }) => [to, from]));
  for (const page of query.pages ?? []) {
    if (!page.pageimage) continue;
    const name = articles.get(normalized.get(page.title) ?? page.title);
    const file = page.pageimage.replaceAll('_', ' ');
    const list = candidates.get(name) ?? [];
    list.push({ file, preferred: false });
    candidates.set(name, list);
    leads.push(file);
  }
}
await describe(leads);
process.stdout.write('\n');

const photos = only ? { ...previous } : {};
const missing = [];
for (const name of names) {
  const detail = pick(name);
  if (!detail) {
    delete photos[name];
    missing.push(name);
    continue;
  }
  photos[name] = {
    file: detail.file,
    author: detail.author?.slice(0, 200) ?? null,
    license: detail.license,
    licenseUrl: detail.licenseUrl,
  };
}

const sorted = Object.fromEntries(Object.entries(photos).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(OUTPUT, `${JSON.stringify(sorted, null, 2)}\n`);
// eslint-disable-next-line no-console -- the command's output
console.log(`${Object.keys(sorted).length} photos, ${missing.length} species without one.`);
// eslint-disable-next-line no-console -- the command's output
if (missing.length) console.log(missing.join(', '));
