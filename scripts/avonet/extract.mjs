// Extracts from AVONET (Tobias et al. 2022, Ecology Letters, CC BY 4.0) the traits of the model's species:
// mass, wing length, trophic niche, migration, habitat.
//
// Usage: node scripts/avonet/extract.mjs <ELEData/TraitData folder>
// Data: "ELEData.zip" on https://figshare.com/articles/dataset/16586228
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [directory] = process.argv.slice(2);
if (!directory) throw new Error('Usage : node scripts/avonet/extract.mjs <dossier TraitData>');

// Plain CSV: no commas in the useful fields, but quotes are possible.
const parse = text => {
  const [header, ...lines] = text
    .trim()
    .split(/\r?\n/)
    .map(line => line.split(',').map(cell => cell.replace(/^"|"$/g, '')));
  return lines.map(cells => Object.fromEntries(header.map((name, index) => [name, cells[index]])));
};
const rows = parse(readFileSync(join(directory, 'AVONET1_BirdLife.csv'), 'utf8'));
const bySpecies = new Map(rows.map(row => [row.Species1.toLowerCase(), row]));

const species = JSON.parse(readFileSync(new URL('../../server/database/species.json', import.meta.url), 'utf8'));
// A few names that differ between IOC (the model) and BirdLife (AVONET).
const SYNONYMS = {
  'poecile palustris': 'parus palustris',
  'poecile montanus': 'parus montanus',
  'periparus ater': 'parus ater',
  'lophophanes cristatus': 'parus cristatus',
  'cyanistes caeruleus': 'parus caeruleus',
  'chloris chloris': 'carduelis chloris',
  'spinus spinus': 'carduelis spinus',
  'linaria cannabina': 'carduelis cannabina',
  'acanthis flammea': 'carduelis flammea',
  'dryobates minor': 'dendrocopos minor',
  'leiopicus medius': 'dendrocopos medius',
  'corvus cornix': 'corvus corone',
  'saxicola rubicola': 'saxicola torquatus',
  'acanthis hornemanni': 'carduelis hornemanni',
  // Species of the world models.
  'anser cygnoides': 'anser cygnoid',
  'argya striata': 'turdoides striata',
  'artamus leucorynchus': 'artamus leucoryn',
  'canachites canadensis': 'falcipennis canadensis',
  'copsychus malabaricus': 'kittacincla malabarica',
  'crinifer concolor': 'corythaixoides concolor',
  'driophlox fuscicauda': 'habia fuscicauda',
  'dryocopus lineatus': 'hylatomus lineatus',
  'dryocopus pileatus': 'hylatomus pileatus',
  'gallirallus philippensis': 'hypotaenidia philippensis',
  'icthyophaga leucogaster': 'haliaeetus leucogaster',
  'lophospiza trivirgata': 'accipiter trivirgatus',
  'ortygornis pondicerianus': 'francolinus pondicerianus',
  'pica nuttallii': 'pica nutalli',
  'porphyrio martinica': 'porphyrio martinicus',
  'pterorhinus perspicillatus': 'garrulax perspicillatus',
  'ramosomyia violiceps': 'amazilia violiceps',
  'rauenia bonariensis': 'pipraeidea bonariensis',
  'saucerottia cyanocephala': 'amazilia cyanocephala',
  'spizelloides arborea': 'passerella arborea',
  'stilpnia cyanicollis': 'tangara cyanicollis',
  'stilpnia larvata': 'tangara larvata',
  'strix virgata': 'ciccaba virgata',
  'tachyspiza badia': 'accipiter badius',
  'thinornis melanops': 'elseyornis melanops',
  'thraupis episcopus': 'tangara episcopus',
  'thraupis palmarum': 'tangara palmarum',
  // Species that BirdLife still counts within another one: the traits of the whole.
  'anas diazi': 'anas platyrhynchos',
  'aphelocoma woodhouseii': 'aphelocoma californica',
  'butorides virescens': 'butorides striata',
  'colibri cyanotus': 'colibri thalassinus',
  'falco rupicolus': 'falco tinnunculus',
  'himantopus leucocephalus': 'himantopus himantopus',
  'himantopus mexicanus': 'himantopus himantopus',
  'pericrocotus speciosus': 'pericrocotus flammeus',
  'pica serica': 'pica pica',
  'picoides dorsalis': 'picoides tridactylus',
  'porphyrio melanotus': 'porphyrio porphyrio',
  'porphyrio poliocephalus': 'porphyrio porphyrio',
  'trogon caligatus': 'trogon violaceus',
};

// Genera split by IOC since the BirdLife taxonomy.
const GENERA = {
  curruca: ['sylvia'],
  ichthyaetus: ['larus'],
  chroicocephalus: ['larus'],
  leucophaeus: ['larus'],
  anarhynchus: ['charadrius'],
  thinornis: ['charadrius'],
  dendrocoptes: ['dendrocopos'],
  astur: ['accipiter'],
  tachyspiza: ['accipiter'],
  coloeus: ['corvus'],
  cecropis: ['hirundo'],
  helopsaltes: ['locustella'],
  botaurus: ['ixobrychus'],
  ardea: ['bubulcus'],
  tetrastes: ['bonasa'],
  phalaropus: ['steganopus'],
  luscinia: ['cyanecula'],
  acanthis: ['carduelis'],
};
// Otherwise, the same epithet in a single neighboring genus: kept only if it is unique.
const byEpithet = new Map();
for (const row of rows) {
  const epithet = row.Species1.toLowerCase().split(' ')[1];
  byEpithet.set(epithet, byEpithet.has(epithet) ? null : row);
}
const find = key => {
  const [genus, epithet] = key.split(' ');
  for (const candidate of [key, SYNONYMS[key], ...(GENERA[genus] ?? []).map(other => `${other} ${epithet}`)]) {
    if (candidate && bySpecies.has(candidate)) return bySpecies.get(candidate);
  }
  return byEpithet.get(epithet) ?? undefined;
};

const number = value => (value && value !== 'NA' ? Number(value) : null);
const traits = {};
const missing = [];
for (const { en, scientific: sci } of species) {
  const key = sci?.toLowerCase();
  const row = key && find(key);
  if (!row) {
    missing.push(`${en} (${sci})`);
    continue;
  }
  traits[en] = {
    mass: number(row.Mass),
    wing: number(row['Wing.Length']),
    trophicNiche: row['Trophic.Niche'] === 'NA' ? null : row['Trophic.Niche'],
    migration: number(row.Migration),
    habitat: row.Habitat === 'NA' ? null : row.Habitat,
  };
}

writeFileSync(new URL('../../server/database/traits.json', import.meta.url), `${JSON.stringify(traits)}\n`);
// eslint-disable-next-line no-console
console.log(`${Object.keys(traits).length} espèces, ${missing.length} sans correspondance :\n${missing.join('\n')}`);
