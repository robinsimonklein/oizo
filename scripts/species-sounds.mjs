#!/usr/bin/env node
// Chooses reference recordings (song, call, drumming…) for the species of the catalog (`server/database/species.json`)
// and writes which ones, with their author, license and best excerpt, to `server/database/sounds.json`. The application
// downloads a recording the first time it is listened to, then keeps its excerpt (`server/utils/species-sound.ts`):
// only this list is versioned.
//
//   node scripts/species-sounds.mjs --model .data/cache/models/sound-birdnet.onnx --work <folder>
//     [--only "Poecile palustris,Parus major"]
//
// Needs `ffmpeg` and the sound model (Settings > Identification and visits downloads it). `--work` keeps what was
// already asked for and listened to: an interrupted run goes on from there.
//
// 1. Wikimedia Commons: the xeno-canto recordings copied there, under a free license. What they hold (song, call…) and
//    their quality rating come from xeno-canto's dataset on GBIF. No key, and nothing is asked of xeno-canto itself.
// 2. iNaturalist, for a species with neither song nor call there: recordings of verified observations under a free
//    license. Their quality varies: one is kept only if the sound model clearly hears the species. They say what they
//    hold only when the observer wrote it ("Song.", "Call. Habitat: …"): those first, otherwise two that do not say.
// The sound model also finds, in the long recordings, the `EXCERPT` seconds where the species is heard best (those of
// European species for Commons, which limits downloads; the others start at their beginning).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import * as ort from 'onnxruntime-node';

const { values: args } = parseArgs({
  options: { model: { type: 'string' }, work: { type: 'string' }, only: { type: 'string' } },
});
if (!args.model || !args.work) {
  console.error('Usage: node scripts/species-sounds.mjs --model <sound model> --work <folder> [--only <names>]');
  process.exit(1);
}

const run = promisify(execFile);
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application; species sounds script)';
const database = name => new URL(`../server/database/${name}`, import.meta.url);
const read = url => JSON.parse(readFileSync(url, 'utf8'));
const OUTPUT = database('sounds.json');
const XENO_CANTO_DATASET = 'b1047888-ae52-4179-9dd5-5448ea342a24';

const EXCERPT = 20;
const RATE = 32_000;
const WINDOW = 3;
const HOP = 1.5;
const MAX_BYTES = 6_000_000;
// What an iNaturalist recording must score, on its best window and on average over its excerpt.
const CLEAR = { best: 0.7, mean: 0.4 };
// The order they are shown in (null: not said, or several), and how many at most.
const KINDS = ['song', 'call', null, 'drumming', 'alarm', 'flight'];
const MAX_KINDS = 4;

mkdirSync(args.work, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
// eslint-disable-next-line no-console -- the command's output
const log = message => console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);

/** What was already found, kept in the work folder. */
const remembered = name => {
  const path = join(args.work, `${name}.json`);
  const known = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return { known, save: () => writeFileSync(path, JSON.stringify(known)) };
};

const request = async (url, init = {}) => {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      ...init,
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(60_000),
    }).catch(error => error);
    if (response.ok) return response;
    if (attempt >= 5 || (response.status && ![429, 500, 502, 503, 504].includes(response.status)))
      throw new Error(`${new URL(url).host} answered ${response.status ?? response.message}`);
    const pause = Number(response.headers?.get('retry-after')) * 1000 || 5000 * 2 ** attempt;
    if (pause > 120_000) throw new Error(`${new URL(url).host} asks to come back in ${pause / 1000} s`);
    log(`  ${new URL(url).host}: ${response.status ?? response.message}, again in ${pause / 1000} s`);
    await wait(pause);
  }
};
// Commons soon refuses a client that downloads fast: one file at a time, a few seconds apart.
// Refused all the same, it is left alone for the time it asks.
let turn = Promise.resolve();
let refusedUntil = 0;
const download = url => {
  if (!url.startsWith('https://upload.wikimedia.org/')) return request(url);
  const response = turn.then(async () => {
    if (Date.now() < refusedUntil) throw new Error('Commons refuses downloads for now');
    const answer = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(60_000) });
    if (answer.ok) return answer;
    refusedUntil = Date.now() + (Number(answer.headers.get('retry-after')) || 60) * 1000;
    throw new Error(`Commons answered ${answer.status}`);
  });
  turn = response.then(() => wait(3000)).catch(() => {});
  return response;
};
const commons = async params => {
  const body = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params });
  return (await request('https://commons.wikimedia.org/w/api.php', { method: 'POST', body })).json();
};

const species = read(database('species.json')).filter(item => item.scientific);
const scientific = new Set(species.map(item => item.scientific));
const only = args.only ? new Set(args.only.split(',').map(name => name.trim())) : null;
// The European species first: a run stopped early leaves the most useful ones.
const european = new Set(read(database('classes/europe.json')).map(item => item.species));
const wanted = species
  .filter(item => !only || only.has(item.scientific))
  .sort((a, b) => Number(european.has(b.en)) - Number(european.has(a.en)));
const outputs = new Map(Object.entries(read(database('classes/sound.json')).species).map(([i, name]) => [name, +i]));

// ---- The sound model

const session = await ort.InferenceSession.create(args.model, { intraOpNumThreads: 4, interOpNumThreads: 1 });
const listened = remembered('listened');

/** The best excerpt of a recording for a species: where it is, how clearly the species is heard. */
const listen = async (url, name) => {
  const key = `${name} ${url}`;
  if (key in listened.known) return listened.known[key];
  const file = join(args.work, createHash('sha1').update(url).digest('hex'));
  let result = null;
  let response;
  try {
    response = await download(url);
  } catch (error) {
    // Not remembered: the next run asks for it again.
    log(`  ${url.split('/').pop()}: ${error.message}`);
    return null;
  }
  try {
    if (Number(response.headers.get('content-length')) > MAX_BYTES) {
      await response.body?.cancel();
      throw new Error('too heavy');
    }
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    const { stdout } = await run(
      'ffmpeg',
      ['-v', 'error', '-t', '180', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', `${RATE}`, '-f', 'f32le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 1024 ** 3, timeout: 60_000 },
    );
    const samples = new Float32Array(new Uint8Array(stdout).buffer, 0, Math.floor(stdout.length / 4));
    const length = samples.length / RATE;
    if (length < 1.5) throw new Error('too short');

    const size = WINDOW * RATE;
    const count = Math.max(1, Math.ceil((length - WINDOW) / HOP) + 1);
    const scores = [];
    for (let from = 0; from < count; from += 16) {
      const batch = Math.min(16, count - from);
      const input = new Float32Array(batch * size);
      for (let i = 0; i < batch; i++) {
        const start = (from + i) * HOP * RATE;
        input.set(samples.subarray(start, start + size), i * size);
      }
      const found = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [batch, size]) });
      const { data } = found.predictions ?? found[session.outputNames[0]];
      const classes = data.length / batch;
      const index = outputs.get(name);
      for (let i = 0; i < batch; i++) scores.push(index === undefined ? 0 : data[i * classes + index]);
    }
    // The windows that fit in an excerpt: the run of them where the species is heard best, the earliest if equal.
    const span = Math.min(count, Math.floor((EXCERPT - WINDOW) / HOP) + 1);
    const mean = from => scores.slice(from, from + span).reduce((sum, score) => sum + score, 0) / span;
    let first = 0;
    for (let from = 1; from + span <= count; from++) if (mean(from) > mean(first) + 1e-3) first = from;
    const start = first * HOP;
    const duration = Math.min(EXCERPT, length - start);
    result = {
      start,
      duration: Math.round(duration * 10) / 10,
      mean: mean(first),
      best: Math.max(...scores.slice(first, first + span)),
    };
  } catch (error) {
    log(`  ${url.split('/').pop()}: ${error.message}`);
  } finally {
    rmSync(file, { force: true });
  }
  listened.known[key] = result;
  return result;
};

// ---- Wikimedia Commons

const catalog = remembered('commons');
if (!catalog.known.files) {
  const files = [];
  let next = {};
  do {
    const { query, continue: more } = await commons({
      list: 'categorymembers',
      cmtitle: 'Category:Xeno-canto',
      cmtype: 'file',
      cmlimit: '500',
      cmprop: 'title',
      ...next,
    });
    files.push(...query.categorymembers.map(item => item.title.replace(/^File:/, '')));
    next = more;
  } while (next);
  catalog.known.files = files;
  catalog.save();
}
if (!catalog.known.details) {
  const details = {};
  const numbers = [...new Set(catalog.known.files.map(file => /XC\d+/.exec(file)?.[0]).filter(Boolean))];
  for (const chunk of chunks(numbers, 100)) {
    const url = new URL('https://api.gbif.org/v1/occurrence/search');
    url.search = new URLSearchParams([
      ['datasetKey', XENO_CANTO_DATASET],
      ['limit', '300'],
      ...chunk.map(number => ['catalogNumber', number]),
    ]).toString();
    const { results } = await (await request(url)).json();
    for (const item of results) {
      const media = item.extensions?.['http://rs.tdwg.org/ac/terms/Multimedia'] ?? [];
      const sound = media.find(entry => entry['http://purl.org/dc/elements/1.1/type'] === 'Sound') ?? {};
      details[item.catalogNumber] = {
        name: item.species,
        type: item.behavior ?? '',
        // 5 is xeno-canto's A, 1 its E.
        rating: Number(sound['http://ns.adobe.com/xap/1.0/Rating'] ?? 0),
        seconds: Number.parseInt(sound['http://purl.org/dc/terms/description'] ?? '0', 10),
      };
    }
  }
  catalog.known.details = details;
  catalog.save();
}

/** What a recording holds, from xeno-canto's words for it: one of `KINDS`, or null when it mixes several. */
const kindOf = type => {
  if (/\?|uncertain|begging|imitat|mimic|subsong|juvenile|nestling|wing|aberrant/i.test(type)) return undefined;
  const kinds = new Set(
    type
      .split(',')
      .map(word => word.trim().toLowerCase())
      .filter(word => word && !/\/|nocturnal|^(fe)?male$|^adult$/.test(word))
      .map(word => {
        if (/drum/.test(word)) return 'drumming';
        if (/alarm|scold/.test(word)) return 'alarm';
        if (/flight call/.test(word)) return 'flight';
        if (/song|duet/.test(word)) return 'song';
        if (/call/.test(word)) return 'call';
        return 'other';
      }),
  );
  // "call, alarm call" is an alarm call, "call, flight call" a flight call.
  if (kinds.size === 2 && kinds.has('call') && !kinds.has('song')) kinds.delete('call');
  if (!kinds.size || kinds.has('other')) return undefined;
  return kinds.size === 1 ? [...kinds][0] : null;
};

const onCommons = new Map();
for (const file of catalog.known.files) {
  const detail = catalog.known.details[/XC\d+/.exec(file)?.[0]];
  const kind = detail && kindOf(detail.type);
  if (kind === undefined || detail.rating < 3 || detail.seconds < 2 || detail.seconds > 180) continue;
  // The name Commons gives it, or its current one.
  const name = [file.split(' ').slice(0, 2).join(' '), detail.name].find(item => scientific.has(item));
  if (!name) continue;
  onCommons.set(name, [...(onCommons.get(name) ?? []), { file, kind, ...detail }]);
}
const commonsUrl = file => {
  const name = file.replaceAll(' ', '_');
  const hash = createHash('md5').update(name).digest('hex');
  return `https://upload.wikimedia.org/wikipedia/commons/${hash[0]}/${hash.slice(0, 2)}/${encodeURIComponent(name)}`;
};

const fromCommons = async ({ scientific: name, en }) => {
  const recordings = onCommons.get(name) ?? [];
  const best = async kind => {
    // The best rated, then the nearest to an excerpt's length, preferably not longer.
    const distance = ({ seconds }) => Math.abs(seconds - EXCERPT) * (seconds > EXCERPT ? 3 : 1);
    const [found] = recordings
      .filter(item => item.kind === kind)
      .sort((a, b) => b.rating - a.rating || distance(a) - distance(b));
    if (!found) return null;
    const { file, seconds } = found;
    // A short one is taken whole. A long one is listened to, for its best part; its beginning if it cannot be.
    const excerpt = seconds > EXCERPT + 5 && european.has(en) ? await listen(commonsUrl(file), en) : null;
    return { kind, file, start: 0, duration: Math.min(seconds, EXCERPT), ...excerpt };
  };
  const chosen = [];
  for (const kind of KINDS.filter(Boolean)) {
    const found = await best(kind);
    if (found) chosen.push(found);
  }
  if (!chosen.some(item => item.kind === 'song' || item.kind === 'call')) {
    const mixed = await best(null);
    if (mixed) chosen.push(mixed);
  }
  return chosen;
};

// ---- iNaturalist

const LICENSES = {
  cc0: ['CC0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  'cc-by': ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
  'cc-by-sa': ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
};
// What the observer's note says the recording holds, when it starts with nothing but that.
const NOTE = /^\s*(alarm calls?|flight calls?|calls?|calling|song|singing|drumming)\s*([.,;:\n]|$)/i;
const kindOfNote = note => {
  const word = NOTE.exec(note ?? '')?.[1].toLowerCase();
  if (!word) return null;
  return word === 'singing' ? 'song' : word === 'calling' ? 'call' : word.split(' ')[0].replace(/s$/, '');
};
const observations = remembered('inaturalist');
let nextAsk = 0;
const fromInaturalist = async ({ scientific: name, en }) => {
  if (!outputs.has(en)) return [];
  // Many of them for the European species, to find those that say what they hold.
  const asked = european.has(en) ? 200 : 15;
  const key = asked === 15 ? name : `${name} ${asked}`;
  if (!observations.known[key]) {
    // Less than one request a second, as iNaturalist asks.
    const at = Math.max(Date.now(), nextAsk);
    nextAsk = at + 1500;
    await wait(at - Date.now());
    const url = new URL('https://api.inaturalist.org/v1/observations');
    url.search = new URLSearchParams({
      taxon_name: name,
      sounds: 'true',
      sound_license: Object.keys(LICENSES).join(','),
      quality_grade: 'research',
      order_by: 'votes',
      per_page: String(asked),
    }).toString();
    const { results } = await (await request(url)).json();
    observations.known[key] = results.flatMap(item =>
      item.sounds
        .filter(sound => LICENSES[sound.license_code] && sound.file_url && !sound.flags?.length)
        .slice(0, 1)
        .map(sound => ({
          kind: kindOfNote(item.description),
          observation: item.id,
          sound: new URL(sound.file_url).pathname.split('/').pop(),
          wav: /wav/.test(sound.file_content_type),
          author: item.user.name?.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '').trim() || item.user.login,
          license: sound.license_code,
        })),
    );
  }
  const candidates = observations.known[key].toSorted((a, b) => Number(a.wav) - Number(b.wav));
  // The first ones in which the species is clearly heard, by different people.
  const clear = async (kind, count) => {
    const chosen = [];
    for (const { observation, sound, author, license } of candidates
      .filter(item => (item.kind ?? null) === kind)
      .slice(0, 10)) {
      if (chosen.length >= count) break;
      if (chosen.some(item => item.author === author)) continue;
      const excerpt = await listen(`https://static.inaturalist.org/sounds/${sound}`, en);
      if (!excerpt || excerpt.best < CLEAR.best || excerpt.mean < CLEAR.mean) continue;
      const [label, licenseUrl] = LICENSES[license];
      chosen.push({ kind, observation, sound, author, license: label, licenseUrl, ...excerpt });
    }
    return chosen;
  };
  const chosen = [...(await clear('song', 1)), ...(await clear('call', 1))];
  if (chosen.length < 2) chosen.push(...(await clear(null, 2 - chosen.length)));
  return chosen;
};

// ---- The list

const chosen = new Map();
const save = () => [listened, observations].forEach(item => item.save());
let done = 0;
// Several at once: the downloads overlap, iNaturalist's requests stay one a second.
const queue = [...wanted];
const work = async () => {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const found = await fromCommons(item);
    if (!found.some(({ kind }) => kind !== 'alarm' && kind !== 'flight' && kind !== 'drumming'))
      found.push(...(await fromInaturalist(item).catch(error => (log(`  ${item.scientific}: ${error.message}`), []))));
    found.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
    if (found.length) chosen.set(item.scientific, found.slice(0, MAX_KINDS));
    if (++done % 25 === 0) {
      save();
      log(`${done}/${wanted.length} species, ${chosen.size} with a recording`);
    }
  }
};
await Promise.all(Array.from({ length: 6 }, work));
save();

// The author and the license as Commons gives them today: a file gone or not free is left out.
const strip = html =>
  html
    ?.replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const credits = remembered('credits');
const files = [...chosen.values()].flat().flatMap(item => (item.file && !credits.known[item.file] ? [item.file] : []));
for (const chunk of chunks(files, 50)) {
  const { query } = await commons({
    prop: 'imageinfo',
    iiprop: 'extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    titles: chunk.map(file => `File:${file}`).join('|'),
  });
  for (const page of query.pages) {
    const meta = page.imageinfo?.[0]?.extmetadata;
    if (!meta) continue;
    credits.known[page.title.replace(/^File:/, '')] = {
      author: strip(meta.Artist?.value)?.slice(0, 200) || null,
      license: strip(meta.LicenseShortName?.value) || null,
      licenseUrl: meta.LicenseUrl?.value || null,
    };
  }
  credits.save();
  log(`${Object.keys(credits.known).length} credits`);
}

const sounds = only && existsSync(OUTPUT) ? read(OUTPUT) : {};
for (const { scientific: name } of wanted) {
  const list = (chosen.get(name) ?? []).flatMap(item => {
    const { kind, start, duration } = item;
    const excerpt = { start, duration };
    if (!item.file) {
      const { observation, sound, author, license, licenseUrl } = item;
      return [{ kind, observation, sound, author, license, licenseUrl, ...excerpt }];
    }
    const credit = credits.known[item.file];
    if (!credit || !/^(cc0|cc by(-sa)? [\d.]+|public domain)/i.test(credit.license ?? '')) return [];
    return [{ kind, file: item.file, ...credit, ...excerpt }];
  });
  if (list.length) sounds[name] = list;
  else delete sounds[name];
}
const sorted = Object.fromEntries(Object.entries(sounds).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(OUTPUT, `${JSON.stringify(sorted, null, 2)}\n`);
log(
  `${Object.keys(sorted).length} species with a recording, ${wanted.filter(item => !sorted[item.scientific]).length} without`,
);
