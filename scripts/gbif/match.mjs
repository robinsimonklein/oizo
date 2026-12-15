// Matches each species of the model with its species identifier in GBIF (`speciesKey`), to find the species
// observed around a site. Run again if `server/database/species.json` changes:
//   node scripts/gbif/match.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const species = JSON.parse(readFileSync(new URL('../../server/database/species.json', import.meta.url), 'utf8'));
const output = new URL('../../server/database/gbif.json', import.meta.url);

// Recent IOC names that GBIF only knows under their former genus.
const SYNONYMS = {
  'Anarhynchus atrifrons': 'Charadrius atrifrons',
  'Anarhynchus bicinctus': 'Charadrius bicinctus',
  'Anarhynchus collaris': 'Charadrius collaris',
  'Anarhynchus marginatus': 'Charadrius marginatus',
  'Anarhynchus mongolus': 'Charadrius mongolus',
  'Anarhynchus nivosus': 'Charadrius nivosus',
  'Anarhynchus obscurus': 'Charadrius obscurus',
  'Anarhynchus pecuarius': 'Charadrius pecuarius',
  'Anarhynchus ruficapillus': 'Charadrius ruficapillus',
  'Anarhynchus wilsonia': 'Charadrius wilsonia',
  'Astur cooperii': 'Accipiter cooperii',
  'Astur gentilis': 'Accipiter gentilis',
  'Botaurus exilis': 'Ixobrychus exilis',
  'Botaurus minutus': 'Ixobrychus minutus',
  'Botaurus sinensis': 'Ixobrychus sinensis',
  'Cecropis rufula': 'Hirundo daurica',
  'Daptrius chimachima': 'Milvago chimachima',
  'Daptrius chimango': 'Milvago chimango',
  'Driophlox fuscicauda': 'Habia fuscicauda',
  'Hesperoburhinus bistriatus': 'Burhinus bistriatus',
  'Lophospiza trivirgata': 'Accipiter trivirgatus',
  'Tachyspiza badia': 'Accipiter badius',
  'Tachyspiza brevipes': 'Accipiter brevipes',
  'Thinornis dubius': 'Charadrius dubius',
  'Thinornis melanops': 'Elseyornis melanops',
  'Thinornis tricollaris': 'Charadrius tricollaris',
};

const match = async name => {
  const url = new URL('https://api.gbif.org/v1/species/match');
  url.searchParams.set('name', SYNONYMS[name] ?? name);
  // The kingdom and class rule out homonyms (Chloris is also a grass genus).
  url.searchParams.set('kingdom', 'Animalia');
  url.searchParams.set('class', 'Aves');
  const result = await (await fetch(url)).json();
  return ['EXACT', 'FUZZY'].includes(result.matchType) ? (result.speciesKey ?? null) : null;
};

const keys = {};
const missing = [];
const queue = species.filter(item => item.fr && item.scientific);
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const key = await match(item.scientific);
      if (key) keys[item.en] = key;
      else missing.push(item.scientific);
    }
  }),
);

writeFileSync(output, `${JSON.stringify(Object.fromEntries(Object.entries(keys).sort()), null, 2)}\n`);
// eslint-disable-next-line no-console
console.log(
  `${Object.keys(keys).length} espèces associées, ${missing.length} sans correspondance :`,
  missing.join(', '),
);
