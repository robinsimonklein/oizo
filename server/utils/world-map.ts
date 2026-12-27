// The world map a species' range is drawn on (`species-range.ts`), and the outline of its land
// (`scripts/world-land.mjs`, which imports this file: no import here).

type Point = readonly number[];
export type Polygons = readonly (readonly (readonly Point[])[])[];

/** The width of the world map, in its own units; whole numbers are precise enough to look at a continent. */
export const WORLD_WIDTH = 4000;

// Equal Earth (Šavrič, Patterson, Jenny, 2018): areas compare, and the north is not blown up as on a web map.
const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const M = Math.sqrt(3) / 2;
const equalEarth = (longitude: number, latitude: number) => {
  const theta = Math.asin(M * Math.sin((latitude * Math.PI) / 180));
  const t2 = theta * theta;
  const t6 = t2 ** 3;
  return [
    ((longitude * Math.PI) / 180) * (Math.cos(theta) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))),
    theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)),
  ] as const;
};
const [HALF_WIDTH] = equalEarth(180, 0);
const [, HALF_HEIGHT] = equalEarth(0, 90);
const SCALE = WORLD_WIDTH / 2 / HALF_WIDTH;
export const WORLD_HEIGHT = Math.round(2 * HALF_HEIGHT * SCALE);

/** A position on the world map, in its units, from the top left. */
export const onWorldMap = ([longitude, latitude]: Point): [number, number] => {
  const [x, y] = equalEarth(longitude!, latitude!);
  return [(x + HALF_WIDTH) * SCALE, (HALF_HEIGHT - y) * SCALE];
};

// How far a point is from the segment between two others, squared.
const offSegment = ([px, py]: Point, [ax, ay]: Point, [bx, by]: Point) => {
  const [dx, dy] = [bx! - ax!, by! - ay!];
  const length = dx * dx + dy * dy;
  const t = length ? Math.min(Math.max(((px! - ax!) * dx + (py! - ay!) * dy) / length, 0), 1) : 0;
  return (px! - ax! - t * dx) ** 2 + (py! - ay! - t * dy) ** 2;
};

/** Leaves out the points that move a line by less than `tolerance` (Douglas-Peucker). */
const simplify = (points: Point[], tolerance: number) => {
  const kept = new Set([0, points.length - 1]);
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let [farthest, distance] = [0, tolerance * tolerance];
    for (let i = from + 1; i < to; i++) {
      const off = offSegment(points[i]!, points[from]!, points[to]!);
      if (off > distance) [farthest, distance] = [i, off];
    }
    if (!farthest) continue;
    kept.add(farthest);
    stack.push([from, farthest], [farthest, to]);
  }
  return points.filter((_, index) => kept.has(index));
};

const area = (ring: Point[]) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = ring[(i + 1) % ring.length]!;
      return sum + x! * nextY! - nextX! * y!;
    }, 0) / 2,
  );

/**
 * Polygons (longitude, latitude) as an SVG path on the world map, to be filled `evenodd`: details under `tolerance` are
 * smoothed out, and what covers less than `smallest` (an islet, a gap) is left out, unless nothing else is there.
 */
export const worldPath = (polygons: Polygons, { tolerance = 1.5, smallest = 6 } = {}) => {
  const rings = polygons.flat().map(ring => ring.map(onWorldMap));
  const visible = rings.filter(ring => area(ring) >= smallest);
  return (visible.length ? visible : rings)
    .map(ring => simplify(ring, tolerance))
    .map(ring => {
      let [x, y] = [0, 0];
      return ring
        .slice(0, -1)
        .map(([pointX, pointY], index) => {
          const [toX, toY] = [Math.round(pointX!), Math.round(pointY!)];
          const step = index ? `l${toX - x} ${toY - y}` : `M${toX} ${toY}`;
          [x, y] = [toX, toY];
          return step;
        })
        .join('');
    })
    .map(path => `${path}z`)
    .join('');
};

/** What a polygon covers of the world map: its area (gaps included) and the box around it. */
const extent = ([outline]: Polygons[number]) => {
  const points = outline!.map(onWorldMap);
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return {
    area: area(points),
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
};
type Extent = ReturnType<typeof extent>;

// A unit is some 10 km.
const NEARBY = 150;
const near = (a: Extent, b: Extent) =>
  a.left - b.right < NEARBY && b.left - a.right < NEARBY && a.top - b.bottom < NEARBY && b.top - a.bottom < NEARBY;

/** The shape of the map shown, width over height: the same for every species. */
const RATIO = 16 / 9;
// Never closer than a continent: a small range says little without what surrounds it.
const MIN_WIDTH = 900;
const MARGIN = 1.15;

/**
 * A range, ready to draw. The specks a modeled range has far from where the species lives (a hundredth of it at most,
 * over 1,500 km away) are left out, and the view is framed on its main parts.
 */
export const drawRange = (polygons: Polygons) => {
  const parts = polygons.map(polygon => ({ polygon, ...extent(polygon) }));
  const total = parts.reduce((sum, part) => sum + part.area, 0);
  const main = parts.filter(part => part.area >= total / 100);
  // Many islands, none of them large: all count.
  const framed = main.length ? main : parts;
  const kept = parts.filter(part => framed.some(other => near(part, other)));

  const [left, right] = [Math.min(...framed.map(part => part.left)), Math.max(...framed.map(part => part.right))];
  const [top, bottom] = [Math.min(...framed.map(part => part.top)), Math.max(...framed.map(part => part.bottom))];
  const width = Math.min(Math.max((right - left) * MARGIN, (bottom - top) * MARGIN * RATIO, MIN_WIDTH), WORLD_WIDTH);
  const height = width / RATIO;
  // Kept within the world when it fits.
  const within = (center: number, size: number, world: number) =>
    size >= world ? (world - size) / 2 : Math.min(Math.max(center - size / 2, 0), world - size);
  const view = [
    within((left + right) / 2, width, WORLD_WIDTH),
    within((top + bottom) / 2, height, WORLD_HEIGHT),
    width,
    height,
  ].map(Math.round) as [number, number, number, number];
  return { path: worldPath(kept.map(part => part.polygon)), view };
};
