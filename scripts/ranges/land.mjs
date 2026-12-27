#!/usr/bin/env node
// Draws the land of the world map that species' ranges are shown on, `app/assets/world-land.json`, from Natural Earth
// (public domain, 1:50m, packaged by `world-atlas`). Run again if the projection (`server/utils/world-map.ts`) changes:
//   node scripts/ranges/land.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';
import { worldPath } from '../../server/utils/world-map.ts';

const topology = JSON.parse(readFileSync(new URL(import.meta.resolve('world-atlas/land-50m.json')), 'utf8'));
const polygons = feature(topology, topology.objects.land).features.flatMap(({ geometry }) =>
  geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates,
);

/** Longitudes followed past 180° rather than jumping to -180°. */
const unwrap = ring => {
  let turn = 0;
  return ring.map(([longitude, latitude], index) => {
    const jump = index ? longitude - ring[index - 1][0] : 0;
    if (jump > 180) turn -= 360;
    if (jump < -180) turn += 360;
    return [longitude + turn, latitude];
  });
};
/** The part of a ring on one side of a meridian (Sutherland-Hodgman). */
const cut = (ring, meridian, side) => {
  const inside = ([longitude]) => (longitude - meridian) * side >= 0;
  const points = ring.slice(0, -1).flatMap((point, index, all) => {
    const next = all[(index + 1) % all.length];
    const kept = inside(point) ? [point] : [];
    if (inside(point) === inside(next)) return kept;
    const share = (meridian - point[0]) / (next[0] - point[0]);
    return [...kept, [meridian, point[1] + share * (next[1] - point[1])]];
  });
  return points.length ? [...points, points[0]] : [];
};
// The land that crosses the 180° meridian (Chukotka, Fiji) is on both edges of the map.
const split = ring => {
  const whole = unwrap(ring);
  return [-360, 0, 360]
    .map(shift => whole.map(([longitude, latitude]) => [longitude + shift, latitude]))
    .map(moved => cut(cut(moved, -180, 1), 180, -1))
    .filter(part => part.length > 3);
};

// Without Antarctica, which no species of the catalog needs.
const land = polygons.filter(([outline]) => !outline.every(([, latitude]) => latitude < -60));
const path = worldPath(land.map(polygon => polygon.flatMap(split)));
writeFileSync(new URL('../../app/assets/world-land.json', import.meta.url), `${JSON.stringify({ path })}\n`);
