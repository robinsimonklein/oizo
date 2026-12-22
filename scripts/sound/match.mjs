// Matches each output of the sound model (BirdNET+) with a species of `server/database/species.json`, by scientific
// name, then by English name for the species the two lists file under different genera (the BirdNET+ taxonomy puts
// the reed buntings in Schoeniclus, the Eurasian wren in Nannus). Outputs that are no species of the reference are
// left out: the sound only weighs among the species the image can propose. Run again with the model's label file when
// the model or `species.json` changes:
//   node scripts/sound/match.mjs BirdNET+_V3.0_Global_12K_Labels.csv
import { readFileSync, writeFileSync } from 'node:fs';

const [labelsFile] = process.argv.slice(2);
if (!labelsFile) {
  console.error('Usage: node scripts/sound/match.mjs <labels.csv>');
  process.exit(1);
}

const species = JSON.parse(readFileSync(new URL('../../server/database/species.json', import.meta.url), 'utf8'));
const output = new URL('../../server/database/classes/sound.json', import.meta.url);

// One CSV line, with quoted fields that may hold commas.
const fields = line => {
  const values = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && quoted && line[i + 1] === '"') {
      value += '"';
      i++;
    } else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      values.push(value);
      value = '';
    } else value += char;
  }
  values.push(value);
  return values;
};

const lines = readFileSync(labelsFile, 'utf8').split(/\r?\n/).filter(Boolean);
const header = fields(lines[0]);
const column = name => header.indexOf(name);
const [ix, scientific, common] = ['ix', 'scientific_name', 'common_name'].map(column);
const labels = lines
  .slice(1)
  .map(line => fields(line))
  .map(row => ({
    index: Number(row[ix]),
    scientific: row[scientific],
    common: row[common],
  }));

const key = name => name.toLowerCase().replace(/[^a-z]/g, '');
const byScientific = new Map(species.map(entry => [entry.scientific.toLowerCase(), entry.en]));
const byEnglish = new Map(species.map(entry => [key(entry.en), entry.en]));

const matched = {};
for (const label of labels) {
  const name = byScientific.get(label.scientific.toLowerCase()) ?? byEnglish.get(key(label.common));
  if (name) matched[label.index] = name;
}

writeFileSync(output, `${JSON.stringify({ classes: labels.length, species: matched }, null, 2)}\n`);
const count = new Set(Object.values(matched)).size;
console.warn(
  `${Object.keys(matched).length} outputs of ${labels.length} matched, ${count} species of ${species.length}`,
);
