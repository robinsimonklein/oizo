#!/usr/bin/env node
// Fills a development database with a week of fake visits, with generated images and no video.
//
//   node scripts/seed-demo.mjs [--days 7] [--site <id>] [--db .data/db.sqlite] [--media .data/media] [--reset]
//
// Seeded detections have an id ending in `-demo`: `--reset` removes them (and their visits and images) before seeding,
// and seeding again starts with that cleanup anyway. Never run it against a real installation's database.
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';

const { values: args } = parseArgs({
  options: {
    days: { type: 'string', default: '7' },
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
  if (!row) throw new Error(`Species not found: ${item.name}`);
  return { ...item, id: row.id };
});

const site = args.site
  ? db.prepare('SELECT id FROM site WHERE id = ?').get(Number(args.site))
  : db.prepare('SELECT id FROM site ORDER BY id LIMIT 1').get();
if (!site) throw new Error('No site: finish the setup wizard first.');
const camera = db.prepare('SELECT id FROM camera WHERE site_id = ? ORDER BY id LIMIT 1').get(site.id);
if (!camera) throw new Error(`No camera on site ${site.id}.`);

const imagePath = (id, image) => join(mediaDir, 'detections', id.slice(0, 6), `${id}.${image}`);

// Removes what an earlier run seeded.
const reset = () => {
  const ids = db.prepare("SELECT id FROM detection WHERE id LIKE '%-demo'").all();
  for (const { id } of ids)
    for (const image of ['snapshot.jpg', 'crop.jpg', 'thumbnail.webp']) rmSync(imagePath(id, image), { force: true });
  db.exec(`
    DELETE FROM visit WHERE id IN (SELECT visit_id FROM detection WHERE id LIKE '%-demo' AND visit_id IS NOT NULL);
    DELETE FROM detection WHERE id LIKE '%-demo';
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

const writeImages = async (id, item) => {
  const x = between(420, 860);
  const y = pick([392, 400, 540, 560]);
  const drawn = bird(item, x, y, random() < 0.5 ? 1 : -1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${scene()}${drawn.svg}</svg>`;
  const snapshot = await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
  mkdirSync(dirname(imagePath(id, 'snapshot.jpg')), { recursive: true });
  await sharp(snapshot).toFile(imagePath(id, 'snapshot.jpg'));

  // The crop on the bird (240 px high), and Frigate's square thumbnail around it.
  const [bx, by, bw, bh] = drawn.box;
  const margin = 0.4;
  const left = Math.max(0, Math.round((bx - bw * margin) * WIDTH));
  const top = Math.max(0, Math.round((by - bh * margin) * HEIGHT));
  const cropWidth = Math.min(WIDTH - left, Math.round(bw * (1 + 2 * margin) * WIDTH));
  const cropHeight = Math.min(HEIGHT - top, Math.round(bh * (1 + 2 * margin) * HEIGHT));
  await sharp(snapshot)
    .extract({ left, top, width: cropWidth, height: cropHeight })
    .resize({ height: 240 })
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
  return drawn.box;
};

// Birds come more in the morning and late in the afternoon.
const hourOfVisit = () =>
  weighted([
    { weight: 3, hours: [7.6, 10] },
    { weight: 1.5, hours: [10, 14] },
    { weight: 2.5, hours: [14, 17.2] },
  ]).hours;

const insertVisit = db.prepare(`
  INSERT INTO visit (site_id, started_at, ended_at, species_id, species_score, reviewed_at, favorite_at, clip_attempts)
  VALUES (?, ?, ?, ?, ?, ?, ?, 5)`);
const insertDetection = db.prepare(`
  INSERT INTO detection (id, camera_id, visit_id, started_at, ended_at, score, species_id, species_score, identified_at,
    identification_attempts, has_snapshot, has_clip, media_saved_at, box, reviewed_at, snapshot_at, alternatives)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, ?, ?)`);

// The model's other guesses: the bird's species first, then two others sharing what is left.
const alternativesOf = (item, score) => {
  const first = score ?? between(0.2, 0.38);
  const others = species.filter(candidate => candidate.id !== item.id);
  const second = pick(others);
  const third = pick(others.filter(candidate => candidate.id !== second.id));
  const rest = 1 - first;
  const secondScore = rest * between(0.45, 0.75);
  return JSON.stringify([
    ...(score === null ? [] : [{ speciesId: item.id, score: first }]),
    { speciesId: second.id, score: Math.round(secondScore * 1000) / 1000 },
    { speciesId: third.id, score: Math.round((rest - secondScore) * between(0.3, 0.7) * 1000) / 1000 },
  ]);
};

const detectionId = (at, index) =>
  `${(at / 1000).toFixed(6)}-${Math.floor(random() * 36 ** 3)
    .toString(36)
    .padStart(3, '0')}${index}-demo`;

// One visit: one species, one to three birds whose presences overlap, sometimes an unsure or unknown species.
const seedVisit = async (start, now, except) => {
  const item = weighted(species.filter(candidate => candidate.id !== except));
  const birds =
    item.size >= 1.7
      ? 1 + Math.floor(random() * 2)
      : weighted([
          { weight: 6, n: 1 },
          { weight: 3, n: 2 },
          { weight: 1, n: 3 },
        ]).n;
  const roll = random();
  const unknown = roll < 0.04;
  const unsure = !unknown && roll < 0.2;
  const score = () => (unknown ? null : unsure ? between(0.45, 0.69) : between(0.72, 0.98));

  const detections = [];
  let cursor = start;
  for (let index = 0; index < birds; index++) {
    const duration = between(6, item.size >= 1.7 ? 150 : 70) * 1000;
    detections.push({ start: cursor, end: cursor + duration, score: score() });
    cursor += between(3, Math.max(4, duration / 1000)) * 1000;
  }
  const end = Math.max(...detections.map(detection => detection.end));
  if (end > now) return null;

  const best = unknown ? null : Math.max(...detections.map(detection => detection.score));
  // Older sure visits are often confirmed already; a few are favorites.
  const reviewed = !unknown && !unsure && now - end > 2 * 86400000 && random() < 0.4 ? end + 3600000 : null;
  const favorite = !unknown && random() < 0.06 ? end + 600000 : null;
  const { lastInsertRowid: visitId } = insertVisit.run(
    site.id,
    start,
    Math.round(end),
    unknown ? null : item.id,
    best,
    reviewed,
    favorite,
  );

  for (const [index, detection] of detections.entries()) {
    const id = detectionId(detection.start, index);
    const box = await writeImages(id, item);
    insertDetection.run(
      id,
      camera.id,
      visitId,
      Math.round(detection.start),
      Math.round(detection.end),
      between(0.72, 0.9),
      unknown ? null : item.id,
      detection.score,
      Math.round(detection.end) + 5000,
      Math.round(detection.end) + 10000,
      JSON.stringify(box),
      reviewed,
      Math.round(detection.start + (detection.end - detection.start) / 2),
      alternativesOf(item, detection.score),
    );
  }
  return { start, end, birds, speciesId: item.id };
};

const removed = reset();
const now = Date.now();
const days = Number(args.days);
let visits = 0;
let birds = 0;

db.exec('BEGIN');
try {
  for (let day = days - 1; day >= 0; day--) {
    const midnight = new Date(now - day * 86400000);
    midnight.setHours(0, 0, 0, 0);
    const count = Math.round(between(12, 26));
    for (let index = 0; index < count; index++) {
      const [from, to] = hourOfVisit();
      const start = midnight.getTime() + between(from, to) * 3600000;
      const visit = await seedVisit(start, now);
      if (!visit) continue;
      visits++;
      birds += visit.birds;
      // Now and then another species comes at the same time.
      if (random() < 0.25) {
        const other = await seedVisit(start + between(5, 40) * 1000, now, visit.speciesId);
        if (other) {
          visits++;
          birds += other.birds;
        }
      }
    }
  }
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}

process.stdout.write(
  `${removed ? `Removed ${removed} seeded detections. ` : ''}Seeded ${visits} visits (${birds} detections) over ${days} days on site ${site.id}.\n`,
);
