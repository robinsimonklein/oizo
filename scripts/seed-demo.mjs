#!/usr/bin/env node
// Fills a development database with a week of fake visits: moments of activity with one to three species, birds that
// overlap and come back, unsure and unnamed ones to review, generated images and, with `ffmpeg` installed, a generated
// video for the latest visits (the birds are in it when their detections say so). Also adds a device, the camera's
// computer, with a day of measurements for the "System" screen.
//
//   node scripts/seed-demo.mjs [--days 7] [--videos 30] [--site <id>] [--db .data/db.sqlite] [--media .data/media]
//
// The database must exist and hold the species: run `pnpm db:push`, start `pnpm dev` once and create the account at
// `/setup` first. Without a site, a "Feeder" site and its camera are created.
//
// Seeded detections have an id ending in `-demo`: seeding again first removes them, with their visits, images and
// videos (`--reset` only removes). Never run it against a real installation's database.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';

const { values: args } = parseArgs({
  options: {
    days: { type: 'string', default: '7' },
    // How many of the latest visits get a video.
    videos: { type: 'string', default: '30' },
    site: { type: 'string' },
    db: { type: 'string', default: process.env.OIZO_DB_FILE_NAME ?? '.data/db.sqlite' },
    media: { type: 'string' },
    reset: { type: 'boolean', default: false },
  },
});
const mediaDir = args.media ?? process.env.OIZO_MEDIA_DIR ?? join(dirname(args.db), 'media');
const db = new DatabaseSync(args.db);
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

// Deterministic randomness: the same data at every run.
let seed = 20261211;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};
const between = (min, max) => min + random() * (max - min);
const pick = items => items[Math.floor(random() * items.length)];
const weighted = items => {
  let roll = random() * items.reduce((sum, item) => sum + item.weight, 0);
  return items.find(item => (roll -= item.weight) < 0) ?? items.at(-1);
};

// Garden species: weight (how often), size of the bird in the image, colors drawn (back, belly, head, cheek, beak).
const SPECIES = [
  { name: 'Great tit', weight: 10, size: 1, colors: ['#6b7d3a', '#f2d23c', '#141414', '#f5f5f0', '#222'] },
  { name: 'Eurasian blue tit', weight: 9, size: 0.85, colors: ['#7f9a5a', '#f0d84a', '#2f6fc0', '#f5f5f0', '#333'] },
  { name: 'European robin', weight: 7, size: 1, colors: ['#7a6248', '#e8823a', '#7a6248', '#e8823a', '#2a2a2a'] },
  { name: 'House sparrow', weight: 8, size: 1, colors: ['#8a6a48', '#b9b2a6', '#7c7c7c', '#d9d2c4', '#3a3a3a'] },
  { name: 'Common chaffinch', weight: 6, size: 1.05, colors: ['#8a6650', '#d49a86', '#6f84a0', '#d49a86', '#8a8a8a'] },
  { name: 'Common blackbird', weight: 4, size: 1.4, colors: ['#1a1a1a', '#262626', '#1a1a1a', '#1a1a1a', '#f0a020'] },
  { name: 'Eurasian nuthatch', weight: 3, size: 1, colors: ['#6f8ba6', '#e0a46a', '#6f8ba6', '#f2efe8', '#333'] },
  {
    name: 'European greenfinch',
    weight: 3,
    size: 1.05,
    colors: ['#6f8a3a', '#b9c45a', '#7a8f45', '#b9c45a', '#d8b8a0'],
  },
  { name: 'European goldfinch', weight: 2, size: 0.9, colors: ['#b08a5a', '#efe6d6', '#c8202a', '#f5f5f0', '#e8d8c0'] },
  { name: 'Common wood pigeon', weight: 2, size: 2, colors: ['#8a8f9c', '#b49aa8', '#7c8494', '#f2f2f2', '#e8b060'] },
  {
    name: 'Eurasian collared dove',
    weight: 2,
    size: 1.7,
    colors: ['#c9b49c', '#ddcdbd', '#cbbcad', '#ddcdbd', '#333'],
  },
  {
    name: 'Great spotted woodpecker',
    weight: 1.5,
    size: 1.4,
    colors: ['#1a1a1a', '#efece4', '#1a1a1a', '#f5f5f0', '#333'],
  },
  { name: 'Coal tit', weight: 2, size: 0.8, colors: ['#6f747a', '#d8cbb6', '#141414', '#f5f5f0', '#222'] },
  { name: 'Eurasian magpie', weight: 1, size: 2, colors: ['#141414', '#f5f5f5', '#141414', '#141414', '#141414'] },
  { name: 'Eurasian jay', weight: 1, size: 1.8, colors: ['#b49488', '#c9a89c', '#e8dcd4', '#1a1a1a', '#222'] },
];

const species = SPECIES.map(item => {
  const row = db.prepare('SELECT id FROM species WHERE english_name = ? COLLATE NOCASE').get(item.name);
  if (!row) throw new Error(`Species not found: ${item.name}. Start the application once (pnpm dev) to fill them.`);
  return { ...item, id: row.id };
});
const byName = name => species.find(item => item.name === name);

const findSite = () =>
  args.site
    ? db.prepare('SELECT id FROM site WHERE id = ?').get(Number(args.site))
    : db.prepare('SELECT id FROM site ORDER BY id LIMIT 1').get();
let site = findSite();
if (!site && !args.site) {
  db.prepare("INSERT INTO site (name, type, created_at) VALUES ('Feeder', 'feeder', ?)").run(Date.now());
  site = findSite();
}
if (!site) throw new Error(`No site ${args.site}.`);
let camera = db.prepare('SELECT id FROM camera WHERE site_id = ? ORDER BY id LIMIT 1').get(site.id);
if (!camera) {
  db.prepare('INSERT INTO camera (site_id, frigate_name, created_at) VALUES (?, ?, ?)').run(
    site.id,
    `feeder-demo-${site.id}`,
    Date.now(),
  );
  camera = db.prepare('SELECT id FROM camera WHERE site_id = ? ORDER BY id LIMIT 1').get(site.id);
}

const imagePath = (id, image) => join(mediaDir, 'detections', id.slice(0, 6), `${id}.${image}`);
const clipPath = visitId => join(mediaDir, 'clips', `${visitId}.mp4`);

// Removes what an earlier run seeded.
const reset = () => {
  const ids = db.prepare("SELECT id FROM detection WHERE id LIKE '%-demo'").all();
  for (const { id } of ids)
    for (const image of ['snapshot.jpg', 'crop.jpg', 'thumbnail.webp']) rmSync(imagePath(id, image), { force: true });
  const visits = db
    .prepare("SELECT DISTINCT visit_id AS id FROM detection WHERE id LIKE '%-demo' AND visit_id IS NOT NULL")
    .all();
  for (const { id } of visits) rmSync(clipPath(id), { force: true });
  db.exec(`
    DELETE FROM visit WHERE id IN (SELECT visit_id FROM detection WHERE id LIKE '%-demo' AND visit_id IS NOT NULL);
    DELETE FROM detection WHERE id LIKE '%-demo';
    DELETE FROM device WHERE id LIKE '%-demo';
  `);
  return ids.length;
};

const WIDTH = 1280;
const HEIGHT = 720;

// A feeder tray seen from above and behind, the same for every image, with a few seeds that change.
const scene = () => {
  const seeds = Array.from(
    { length: 70 },
    () =>
      `<ellipse cx="${between(380, 900).toFixed(0)}" cy="${between(410, 520).toFixed(0)}" rx="5" ry="3" fill="${pick(['#c9a86a', '#8a6a3a', '#e6d3a3', '#3a3a2a'])}"/>`,
  ).join('');
  const planks = Array.from(
    { length: 9 },
    (_, index) =>
      `<rect x="0" y="${index * 80}" width="${WIDTH}" height="76" fill="${index % 2 ? '#8b7b66' : '#958570'}"/>`,
  ).join('');
  return `
    <rect width="${WIDTH}" height="${HEIGHT}" fill="#5e5242"/>
    ${planks}
    <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" fill="#2d3a22" opacity="0.18"/>
    <polygon points="330,390 950,390 1010,560 270,560" fill="#7a5a36"/>
    <polygon points="350,400 930,400 975,540 305,540" fill="#3f4a3a"/>
    ${seeds}
    <rect x="270" y="560" width="740" height="26" fill="#5e4428"/>
    <rect x="300" y="586" width="34" height="110" fill="#4d3820"/>
    <rect x="946" y="586" width="34" height="110" fill="#4d3820"/>
  `;
};

// A bird in profile: tail, body, belly, head, cheek, eye and beak. `x`, `y`: the middle of its feet.
const bird = ({ size, colors: [back, belly, head, cheek, beak] }, x, y, facing) => {
  const s = 46 * size;
  const flip = facing < 0 ? `translate(${2 * x} 0) scale(-1 1)` : '';
  return {
    svg: `<g transform="${flip}">
      <polygon points="${x - s * 1.9},${y - s * 0.5} ${x - s * 0.7},${y - s * 0.95} ${x - s * 0.7},${y - s * 0.55}" fill="${back}"/>
      <ellipse cx="${x}" cy="${y - s * 0.75}" rx="${s * 1.05}" ry="${s * 0.7}" fill="${back}"/>
      <ellipse cx="${x + s * 0.2}" cy="${y - s * 0.55}" rx="${s * 0.75}" ry="${s * 0.45}" fill="${belly}"/>
      <circle cx="${x + s * 0.9}" cy="${y - s * 1.35}" r="${s * 0.5}" fill="${head}"/>
      <ellipse cx="${x + s * 0.95}" cy="${y - s * 1.25}" rx="${s * 0.28}" ry="${s * 0.2}" fill="${cheek}"/>
      <circle cx="${x + s * 1.1}" cy="${y - s * 1.45}" r="${s * 0.08}" fill="#0a0a0a"/>
      <polygon points="${x + s * 1.35},${y - s * 1.45} ${x + s * 1.75},${y - s * 1.35} ${x + s * 1.35},${y - s * 1.25}" fill="${beak}"/>
      <line x1="${x - s * 0.15}" y1="${y - s * 0.1}" x2="${x - s * 0.15}" y2="${y + s * 0.15}" stroke="#4a3a2a" stroke-width="${s * 0.08}"/>
      <line x1="${x + s * 0.25}" y1="${y - s * 0.1}" x2="${x + s * 0.25}" y2="${y + s * 0.15}" stroke="#4a3a2a" stroke-width="${s * 0.08}"/>
    </g>`,
    // The box around it, relative to the image: x, y, width, height.
    box: [(x - s * 2) / WIDTH, (y - s * 1.95) / HEIGHT, (s * 3.85) / WIDTH, (s * 2.15) / HEIGHT].map(
      value => Math.round(Math.min(Math.max(value, 0), 1) * 1000) / 1000,
    ),
  };
};

const svgOf = content => `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${content}</svg>`;

// Where a bird can stand: the far and the near edge of the tray.
const SPOTS = [430, 600, 770, 900].map(x => ({ x, y: 398 })).concat([380, 545, 710, 880].map(x => ({ x, y: 548 })));

/** A detection's snapshot (every bird there at that time), then its crop and Frigate's square thumbnail. */
const writeImages = async (id, background, present, box) => {
  const snapshot = await sharp(Buffer.from(svgOf(background + present.map(item => item.drawn.svg).join(''))))
    .jpeg({ quality: 80 })
    .toBuffer();
  mkdirSync(dirname(imagePath(id, 'snapshot.jpg')), { recursive: true });
  await sharp(snapshot).toFile(imagePath(id, 'snapshot.jpg'));

  const [bx, by, bw, bh] = box;
  const margin = 0.4;
  const left = Math.max(0, Math.round((bx - bw * margin) * WIDTH));
  const top = Math.max(0, Math.round((by - bh * margin) * HEIGHT));
  const cropWidth = Math.min(WIDTH - left, Math.round(bw * (1 + 2 * margin) * WIDTH));
  const cropHeight = Math.min(HEIGHT - top, Math.round(bh * (1 + 2 * margin) * HEIGHT));
  await sharp(snapshot)
    .extract({ left, top, width: cropWidth, height: cropHeight })
    .jpeg({ quality: 80 })
    .toFile(imagePath(id, 'crop.jpg'));
  const side = Math.min(HEIGHT, Math.max(cropWidth, cropHeight));
  const squareLeft = Math.min(Math.max(0, left + cropWidth / 2 - side / 2), WIDTH - side);
  const squareTop = Math.min(Math.max(0, top + cropHeight / 2 - side / 2), HEIGHT - side);
  await sharp(snapshot)
    .extract({ left: Math.round(squareLeft), top: Math.round(squareTop), width: side, height: side })
    .resize(175, 175)
    .webp({ quality: 75 })
    .toFile(imagePath(id, 'thumbnail.webp'));
};

// Birds come more in the morning and late in the afternoon.
const hourOfVisit = () =>
  weighted([
    { weight: 3, hours: [7.6, 10] },
    { weight: 1.5, hours: [10, 14] },
    { weight: 2.5, hours: [14, 17.2] },
  ]).hours;

const insertVisit = db.prepare(`
  INSERT INTO visit (site_id, started_at, ended_at, clip_attempts) VALUES (?, ?, ?, 5)`);
// Favorites are each account's own: every account gets the same ones.
const insertFavorites = db.prepare('INSERT INTO favorite (user_id, visit_id, created_at) SELECT id, ?, ? FROM user');
const insertSpecies = db.prepare(`
  INSERT INTO visit_species (visit_id, species_id, birds, detections, score, reviewed) VALUES (?, ?, ?, ?, ?, ?)`);
const insertDetection = db.prepare(`
  INSERT INTO detection (id, camera_id, visit_id, started_at, ended_at, last_seen_at, score, species_id, species_score,
    identified_at, identification_attempts, has_snapshot, has_clip, media_saved_at, box, reviewed_at, snapshot_at,
    alternatives)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, ?, ?)`);

const round = value => Math.round(value * 1000) / 1000;

// The model's guesses: the bird's species first (when it named one), then two others sharing what is left.
const alternativesOf = (item, score) => {
  const first = score ?? between(0.2, 0.38);
  const others = species.filter(candidate => candidate.id !== item.id);
  const second = pick(others);
  const third = pick(others.filter(candidate => candidate.id !== second.id));
  const rest = 1 - first;
  const secondScore = rest * between(0.45, 0.75);
  return JSON.stringify([
    { speciesId: item.id, score: round(first) },
    { speciesId: second.id, score: round(secondScore) },
    { speciesId: third.id, score: round((rest - secondScore) * between(0.3, 0.7)) },
  ]);
};

const detectionId = (at, index) =>
  `${(at / 1000).toFixed(6)}-${Math.floor(random() * 36 ** 3)
    .toString(36)
    .padStart(3, '0')}${index}-demo`;

/** The largest number of intervals open at the same time (as `maxSimultaneous`). */
const headcount = intervals => {
  const changes = intervals
    .flatMap(({ start, left }) => [
      { at: start, delta: 1 },
      { at: left, delta: -1 },
    ])
    .sort((a, b) => a.at - b.at || a.delta - b.delta);
  let present = 0;
  return changes.reduce((max, { delta }) => Math.max(max, (present += delta)), 0);
};

// What the model made of a species' birds in a moment.
const rollState = () => {
  const roll = random();
  return roll < 0.05 ? 'unknown' : roll < 0.22 ? 'unsure' : 'sure';
};
const scoreOf = state => (state === 'unknown' ? null : state === 'unsure' ? between(0.45, 0.69) : between(0.72, 0.98));

/** A random moment: one to three species, each with one to three birds, some of which leave and come back. */
const randomPlan = () => {
  const count = weighted([
    { weight: 55, n: 1 },
    { weight: 33, n: 2 },
    { weight: 12, n: 3 },
  ]).n;
  const plan = [];
  for (let index = 0; index < count; index++) {
    const item = weighted(species.filter(candidate => !plan.some(entry => entry.item === candidate)));
    const birds =
      item.size >= 1.7
        ? 1
        : weighted([
            { weight: 6, n: 1 },
            { weight: 3, n: 2 },
            { weight: 1, n: 3 },
          ]).n;
    plan.push({ item, birds, state: rollState(), offset: index ? between(2, 30) : 0, returns: random() < 0.3 });
  }
  return plan;
};

/**
 * One moment of activity, from a plan: `{ item, birds, state, offset (s), returns }` per species. Returns nothing when
 * it would end in the future.
 */
const seedMoment = async (start, now, plan = randomPlan()) => {
  // Each bird's presences: a spot on the tray, free while it is there.
  const detections = [];
  const freeSpot = (from, to) => {
    const taken = detections.filter(other => other.start < to && from < other.end).map(other => other.spot);
    return pick(SPOTS.filter(spot => !taken.includes(spot))) ?? pick(SPOTS);
  };
  const add = (entry, from) => {
    const end = from + between(5, entry.item.size >= 1.7 ? 60 : 40) * 1000;
    const spot = freeSpot(from, end);
    const drawn = bird(entry.item, spot.x, spot.y, random() < 0.5 ? 1 : -1);
    // Frigate ends a detection a moment after it last saw the bird; its API alone does not say when.
    const left = random() < 0.85 ? end - between(1, 3) * 1000 : end;
    detections.push({
      ...entry,
      start: from,
      end,
      left,
      lastSeen: left < end,
      spot,
      drawn,
      score: scoreOf(entry.state),
    });
    return left;
  };
  for (const entry of plan) {
    let cursor = start + entry.offset * 1000;
    for (let index = 0; index < entry.birds; index++) {
      const left = add(entry, cursor);
      if (entry.returns && index === 0) add(entry, left + between(4, 20) * 1000);
      cursor += between(2, 12) * 1000;
    }
  }
  detections.sort((a, b) => a.start - b.start);

  const visitStart = Math.round(detections[0].start);
  const visitEnd = Math.round(Math.max(...detections.map(detection => detection.left)));
  if (visitEnd > now) return null;

  const named = detections.filter(detection => detection.state !== 'unknown');
  const sure = named.length === detections.length && detections.every(detection => detection.state === 'sure');
  // Older sure visits are often confirmed already; a few are favorites.
  const reviewed = sure && now - visitEnd > 2 * 86400000 && random() < 0.4 ? visitEnd + 3600000 : null;
  const favorite = sure && random() < 0.08 ? visitEnd + 600000 : null;
  const { lastInsertRowid: visitId } = insertVisit.run(site.id, visitStart, visitEnd);
  if (favorite) insertFavorites.run(visitId, favorite);

  const presences = plan
    .filter(entry => entry.state !== 'unknown')
    .map(entry => {
      const own = detections.filter(detection => detection.item === entry.item);
      return { id: entry.item.id, own, score: Math.max(...own.map(detection => detection.score)) };
    })
    .sort((a, b) => b.own.length - a.own.length || b.score - a.score);
  for (const { id, own, score } of presences)
    insertSpecies.run(visitId, id, headcount(own), own.length, score, reviewed ? 1 : 0);

  const background = scene();
  for (const [index, detection] of detections.entries()) {
    const id = detectionId(detection.start, index);
    const snapshotAt = detection.start + (detection.left - detection.start) / 2;
    const present = detections.filter(other => other.start <= snapshotAt && snapshotAt <= other.left);
    await writeImages(id, background, present, detection.drawn.box);
    insertDetection.run(
      id,
      camera.id,
      visitId,
      Math.round(detection.start),
      Math.round(detection.end),
      detection.lastSeen ? Math.round(detection.left) : null,
      between(0.72, 0.9),
      detection.state === 'unknown' ? null : detection.item.id,
      detection.score,
      Math.round(detection.end) + 5000,
      Math.round(detection.end) + 10000,
      JSON.stringify(detection.drawn.box),
      reviewed,
      Math.round(snapshotAt),
      alternativesOf(detection.item, detection.score),
    );
  }
  return { visitId, start: visitStart, end: visitEnd, background, detections };
};

// The video starts this many seconds before its visit (kept as its `clip_pre_roll`) and ends this many after it, as the
// application's `VIDEO_TAIL`.
const PADDING = 2;
const VIDEO_WIDTH = 960;
const FPS = 12;

// The sound's rate, as the feeder's microphone gives it.
const AUDIO_RATE = 24000;

/**
 * The moment's sound, as ffmpeg inputs: a soft background noise, and each bird calling now and then while its
 * detection lasts, short rising whistles in a pitch of its own.
 */
const soundOf = (detections, start, duration) => {
  const calls = detections.map((detection, index) => {
    const from = ((detection.start - start) / 1000 + PADDING).toFixed(2);
    const to = ((detection.left - start) / 1000 + PADDING).toFixed(2);
    // Calls a second, how high, and how much of each period is sung.
    const rate = (1.5 + (index % 3) * 0.8).toFixed(2);
    const pitch = 2400 + (index % 5) * 900;
    const within = `(mod(t*${rate},1)/${rate})`;
    // Each whistle swells and fades: cut short, it would click across every frequency.
    const envelope = `lt(mod(t*${rate},1),0.18)*sin(PI*mod(t*${rate},1)/0.18)`;
    return `between(t,${from},${to})*${envelope}*sin(2*PI*(${pitch}*${within}+9000*${within}*${within}))`;
  });
  const song = calls.length ? `0.12*(${calls.join('+')})` : '0';
  return [
    ...['-f', 'lavfi', '-i', `aevalsrc='${song}':s=${AUDIO_RATE}:d=${duration}`],
    ...['-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.01:r=${AUDIO_RATE}:d=${duration}`],
  ];
};

/** The moment's video: the tray, each bird hopping on its spot while its detection lasts, and calling. */
const writeClip = async ({ visitId, start, end, background, detections }, work) => {
  const duration = ((end - start) / 1000 + 2 * PADDING).toFixed(2);
  const png = (name, content) =>
    sharp(Buffer.from(svgOf(content)))
      .resize({ width: VIDEO_WIDTH })
      .png()
      .toFile(join(work, name))
      .then(() => ['-framerate', String(FPS), '-loop', '1', '-t', duration, '-i', join(work, name)]);

  const inputs = [await png('background.png', background)];
  const filters = [];
  for (const [index, detection] of detections.entries()) {
    inputs.push(await png(`bird-${index}.png`, detection.drawn.svg));
    const from = ((detection.start - start) / 1000 + PADDING).toFixed(2);
    const to = ((detection.left - start) / 1000 + PADDING).toFixed(2);
    const sway = (4 + (index % 3) * 3).toFixed(0);
    const pace = (1.1 + (index % 4) * 0.35).toFixed(2);
    filters.push(
      `[${index ? `v${index}` : '0'}][${index + 1}]overlay=x='${sway}*sin(${pace}*t)':y='-abs(4*sin(${pace}*2.3*t))':enable='between(t,${from},${to})'[v${index + 1}]`,
    );
  }

  // The sound's two inputs come after the images.
  const song = inputs.length;
  inputs.push(soundOf(detections, start, duration));
  filters.push(`[${song}:a][${song + 1}:a]amix=inputs=2:normalize=0[a]`);

  mkdirSync(dirname(clipPath(visitId)), { recursive: true });
  const { status, stderr } = spawnSync(
    'ffmpeg',
    [
      ...['-y', '-loglevel', 'error'],
      ...inputs.flat(),
      ...['-filter_complex', filters.join(';'), '-map', `[v${detections.length}]`, '-map', '[a]'],
      ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', '-g', String(FPS)],
      ...['-c:a', 'aac', '-b:a', '64k', '-shortest'],
      ...['-movflags', '+faststart', clipPath(visitId)],
    ],
    { encoding: 'utf8' },
  );
  if (status !== 0) throw new Error(`ffmpeg failed: ${stderr}`);
  db.prepare(
    'UPDATE visit SET clip_saved_at = ?, clip_started_at = ?, clip_ended_at = ?, clip_pre_roll = ?, clip_attempts = 0 WHERE id = ?',
  ).run(Date.now(), start, end, PADDING, visitId);
};

const removed = reset();
if (args.reset) {
  process.stdout.write(`Removed ${removed} seeded detections.\n`);
  process.exit(0);
}

const now = Date.now();
const days = Number(args.days);
const moments = [];

db.exec('BEGIN');
try {
  for (let day = days - 1; day >= 0; day--) {
    const midnight = new Date(now - day * 86400000);
    midnight.setHours(0, 0, 0, 0);
    const starts = Array.from({ length: Math.round(between(12, 24)) }, () => {
      const [from, to] = hourOfVisit();
      return midnight.getTime() + between(from, to) * 3600000;
    }).sort((a, b) => a - b);
    let free = 0;
    for (const start of starts) {
      // Closer than the visit gap, it would be the same visit.
      if (start < free) continue;
      const moment = await seedMoment(start, now);
      if (!moment) continue;
      moments.push(moment);
      free = moment.end + 120_000;
    }
  }

  // Always the same busy moment a few minutes ago, to work on: two sure great tits, a blue tit the model hesitates on,
  // which leaves and comes back, and a bird it could not name.
  const showcase = await seedMoment(now - 8 * 60_000, now, [
    { item: byName('Great tit'), birds: 2, state: 'sure', offset: 0, returns: false },
    { item: byName('Eurasian blue tit'), birds: 1, state: 'unsure', offset: 6, returns: true },
    { item: byName('European robin'), birds: 1, state: 'unknown', offset: 14, returns: false },
  ]);
  if (showcase) moments.push(showcase);
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}

// A device for the "System" screen: the camera's computer, with a day of measurements (warmer in the afternoon).
const seedDevice = () => {
  const report = { cpu: 0, memory: 0, disk: 41.2, temperature: 0, uptime: 6 * 86_400 };
  const insertMetric = db.prepare(
    'INSERT OR IGNORE INTO device_metric (device_id, name, instance, time, value) VALUES (?, ?, ?, ?, ?)',
  );
  const insertTrend = db.prepare(
    'INSERT OR IGNORE INTO device_trend (device_id, name, instance, time, sum, count) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const warmthAt = time => Math.max(0, Math.sin(((new Date(time).getHours() - 8) / 12) * Math.PI));
  const measuresAt = time => ({
    cpu: round(between(18, 30) + warmthAt(time) * 10),
    memory: round(between(52, 55)),
    disk: report.disk,
    temperature: round(44 + warmthAt(time) * 9 + between(0, 1.5)),
  });
  db.prepare('INSERT INTO device (id, kind, name, last_seen_at, latest, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    'camera-demo',
    'agent',
    'Feeder camera',
    now,
    '{}',
    now,
  );
  const minute = Math.floor(now / 60_000) * 60_000;
  // A day by the minute, and a week by slice of ten minutes (the minutes of the last day are in both).
  for (let ago = 7 * 24 * 6; ago >= 0; ago--) {
    const time = Math.floor(now / 600_000) * 600_000 - ago * 600_000;
    for (const [name, value] of Object.entries(measuresAt(time)))
      insertTrend.run('camera-demo', name, '', time, value, 1);
  }
  for (let ago = 24 * 60; ago >= 0; ago--) {
    const time = minute - ago * 60_000;
    Object.assign(report, measuresAt(time));
    for (const [name, value] of Object.entries(report).filter(([name]) => name !== 'uptime'))
      insertMetric.run('camera-demo', name, '', time, value);
  }
  const gigabyte = 1024 ** 3;
  const latest = {
    ...report,
    memoryBytes: { used: Math.round((report.memory / 100) * 0.4 * gigabyte), total: Math.round(0.4 * gigabyte) },
    diskBytes: { used: Math.round(0.412 * 29 * gigabyte), total: 29 * gigabyte },
  };
  db.prepare('UPDATE device SET latest = ? WHERE id = ?').run(JSON.stringify(latest), 'camera-demo');
};
try {
  seedDevice();
} catch {
  // A database from before the "System" screen has no table for it.
}

const count = moments.reduce((sum, moment) => sum + moment.detections.length, 0);
process.stdout.write(
  `${removed ? `Removed ${removed} seeded detections. ` : ''}Seeded ${moments.length} visits (${count} detections) over ${days} days on site ${site.id}.\n`,
);

const wanted = moments.sort((a, b) => b.start - a.start).slice(0, Number(args.videos));
if (wanted.length && spawnSync('ffmpeg', ['-version']).status !== 0) {
  process.stdout.write('No video: ffmpeg was not found.\n');
} else if (wanted.length) {
  const work = mkdtempSync(join(tmpdir(), 'oizo-seed-'));
  try {
    for (const moment of wanted) await writeClip(moment, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  process.stdout.write(`Wrote ${wanted.length} videos.\n`);
}
