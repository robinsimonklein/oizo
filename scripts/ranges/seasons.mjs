#!/usr/bin/env node
// Works out when each migratory species is where, on the grid of `shared.mjs`, and writes it to
// `server/database/range-seasons.json`. iNaturalist's ranges hold all seasons together: this comes from GBIF, by
// comparing how much of all the birds observed around a place are of the species, in June and July, from December to
// February, and in between. Run after `match.mjs`:
//   node scripts/ranges/seasons.mjs --work <folder> [--only "Sylvia atricapilla,Hirundo rustica"]
//
// 32 requests a species, 15 minutes or so for all. `--work` keeps what was already worked out: an interrupted run goes
// on from there.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { around, cellArea, COLUMNS, coverage, each, observations, publishedRange, ROWS } from './shared.mjs';

const { values: args } = parseArgs({ options: { work: { type: 'string' }, only: { type: 'string' } } });
if (!args.work) {
  console.error('Usage: node scripts/ranges/seasons.mjs --work <folder> [--only <names>]');
  process.exit(1);
}
mkdirSync(args.work, { recursive: true });

const database = name => new URL(`../../server/database/${name}`, import.meta.url);
const read = name => JSON.parse(readFileSync(database(name), 'utf8'));
const [species, gbif, traits, ranges] = ['species.json', 'gbif.json', 'traits.json', 'ranges.json'].map(read);

const SEASONS = { summer: [6, 7], winter: [12, 1, 2], spring: [4, 5], autumn: [9, 10] };
// Held for sedentary by AVONET, and yet winter visitors in much of their range. The other sedentary species are left out:
// quiet in summer, those of the forests would seem to be there in winter only.
const ALSO = ['Spinus spinus', 'Spinus pinus'];
const BIRDS = 212;
// Fewer birds observed around a place in a season say nothing of who is missing.
const ENOUGH_BIRDS = 300;
// Fewer of the species, over the seasons, may be strays.
const ENOUGH = 4;
// Seen that much less often in one season than in the other: not there. A bird that no longer sings is seen less, which
// is not that.
const ABSENT = 0.08;
// How far a place takes the season of the nearest place where it is known, in cells (some 300 km each).
const REACH = 3;
// The least a season covers of the range to be shown.
const FEW = 0.02;
const TRACES = 0.05;

const seasonsOf = async taxon =>
  Object.fromEntries(
    await Promise.all(Object.entries(SEASONS).map(async ([name, months]) => [name, await observations(taxon, months)])),
  );
/** A cell with its neighbors, which count half. */
const smooth = (counts, cell) => around(cell).reduce((sum, near) => sum + counts[near] * (near === cell ? 1 : 0.5), 0);

const all = await seasonsOf(BIRDS);

/** `y`: all year, `s`: summer (of the north), `w`: winter, `p`: on passage; `?`: not known. */
const seasonOf = (seen, cell) => {
  const rate = {};
  let total = 0;
  for (const name of Object.keys(SEASONS)) {
    const [count, birds] = [smooth(seen[name], cell), smooth(all[name], cell)];
    total += count;
    rate[name] = birds < ENOUGH_BIRDS ? null : count / birds;
  }
  if (total < ENOUGH || rate.summer === null || rate.winter === null) return '?';
  const most = Math.max(rate.summer, rate.winter);
  if (Math.max(rate.spring ?? 0, rate.autumn ?? 0) * ABSENT > most) return 'p';
  if (rate.winter < rate.summer * ABSENT) return 's';
  if (rate.summer < rate.winter * ABSENT) return 'w';
  return 'y';
};

/** Runs of a same season, the length first: `12.3s` is twelve cells away from the range, then three of summer. */
const encode = cells => cells.replace(/(.)\1*/g, run => `${run.length > 1 ? run.length : ''}${run[0]}`);

const workOut = async ({ en, scientific }) => {
  const [version, taxon] = ranges[scientific].split('/');
  const [seen, polygons] = await Promise.all([seasonsOf(gbif[en]), publishedRange(taxon, version)]);
  const covered = coverage(polygons);
  const cells = Array.from({ length: ROWS * COLUMNS }, (_, cell) => cell);
  // A cell further than the range, for its edges.
  const inside = cells.filter(cell => around(cell).some(near => covered[near] > 0));
  const known = Array(ROWS * COLUMNS).fill('.');
  for (const cell of inside) known[cell] = seasonOf(seen, cell);
  // A season kept for a few places only is more likely an accident of the observations.
  const area = letter =>
    inside.reduce((sum, cell) => sum + (!letter || known[cell] === letter ? covered[cell] * cellArea(cell) : 0), 0);
  for (const letter of ['y', 's', 'w', 'p'].filter(letter => area(letter) < area() * FEW)) {
    for (const cell of inside) if (known[cell] === letter) known[cell] = '?';
  }
  const unknown = inside.filter(cell => known[cell] === '?');
  const filled = [...known];
  // When little is not known, it is not worth a season of its own.
  const farthest = area('?') < area() * FEW ? 4 * REACH : REACH;
  for (const cell of unknown) {
    for (let reach = 1; reach <= farthest && filled[cell] === '?'; reach++) {
      const votes = {};
      for (const near of around(cell, reach)) votes[known[near]] = (votes[known[near]] ?? 0) + 1;
      delete votes['.'];
      delete votes['?'];
      filled[cell] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '?';
    }
  }
  return encode(filled.join(''));
};

/** Without the few cells still not known: they would add a line to the legend for what cannot be seen. */
const withoutTraces = runs => {
  const count = letters =>
    [...runs.matchAll(/(\d*)([.yswp?])/g)]
      .filter(([, , letter]) => letters.includes(letter))
      .reduce((sum, [, length]) => sum + Number(length || 1), 0);
  if (count('?') >= count('yswp?') * TRACES) return runs;
  const cells = runs.replace(/(\d*)([.yswp?])/g, (_, length, letter) =>
    (letter === '?' ? '.' : letter).repeat(Number(length || 1)),
  );
  return encode(cells);
};

const only = args.only?.split(',').map(name => name.trim());
const migratory = species.filter(
  ({ en, scientific }) =>
    ranges[scientific] &&
    gbif[en] &&
    (traits[en]?.migration > 1 || ALSO.includes(scientific)) &&
    (!only || only.includes(scientific)),
);
const kept = name => join(args.work, `${name}.txt`);
let done = 0;
// Each species asks for 32 tiles at once.
await each(migratory, 3, async item => {
  const file = kept(`${item.scientific} ${ranges[item.scientific].replace('/', '-')}`);
  if (!existsSync(file) || only) writeFileSync(file, await workOut(item));
  done++;
  // eslint-disable-next-line no-console -- the command's output
  if (done % 100 === 0) console.log(`${done} of ${migratory.length}`);
});

const seasons = only ? read('range-seasons.json') : {};
for (const { scientific } of migratory) {
  const runs = readFileSync(kept(`${scientific} ${ranges[scientific].replace('/', '-')}`), 'utf8');
  if (/[yswp]/.test(runs)) seasons[scientific] = withoutTraces(runs);
}
writeFileSync(database('range-seasons.json'), `${JSON.stringify(seasons, Object.keys(seasons).sort(), 2)}\n`);
// eslint-disable-next-line no-console -- the command's output
console.log(`${Object.keys(seasons).length} species with their seasons, of ${migratory.length} that migrate`);
