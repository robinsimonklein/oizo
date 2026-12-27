// The world map a species' range is drawn on (`species-range.ts`), and the outline of its land
// (`scripts/ranges/land.mjs`, which imports this file: no import here).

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
const near = (a: Extent, b: Extent, distance = NEARBY) =>
  a.left - b.right < distance &&
  b.left - a.right < distance &&
  a.top - b.bottom < distance &&
  b.top - a.bottom < distance;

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
  const shown = main.length ? main : parts;
  const kept = parts.filter(part => shown.some(other => near(part, other)));
  // Europe's birds taken to New Zealand are drawn there, but do not make the map show the whole world.
  const largest = shown.filter(part => part.area >= total / 20);
  const framed = largest.length ? shown.filter(part => largest.some(other => near(part, other, 4 * NEARBY))) : shown;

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

/** The seasons of `range-seasons.json`, by their letter there. */
const SEASONS = { y: 'year', s: 'summer', w: 'winter', p: 'passage', '?': 'unknown' } as const;
type Letter = keyof typeof SEASONS;
const LETTERS = Object.keys(SEASONS) as Letter[];

// The grid the seasons are given on (`scripts/ranges/shared.mjs`), and how much finer they are drawn.
const ROWS = 64;
const COLUMNS = 128;
const FINER = 8;

/** The outline of the cells of a grid that are `inside`, as closed lines along their edges. */
const outline = (inside: (..._cell: [column: number, row: number]) => boolean, columns: number, rows: number) => {
  // Each edge between a cell inside and one outside, from the corner it starts at, the inside on its right.
  const edges = new Map<number, number[]>();
  const corner = (column: number, row: number) => row * (columns + 1) + column;
  const add = (from: number, to: number) => edges.set(from, [...(edges.get(from) ?? []), to]);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (!inside(column, row)) continue;
      const [topLeft, topRight] = [corner(column, row), corner(column + 1, row)];
      const [bottomLeft, bottomRight] = [corner(column, row + 1), corner(column + 1, row + 1)];
      if (!row || !inside(column, row - 1)) add(topLeft, topRight);
      if (column === columns - 1 || !inside(column + 1, row)) add(topRight, bottomRight);
      if (row === rows - 1 || !inside(column, row + 1)) add(bottomRight, bottomLeft);
      if (!column || !inside(column - 1, row)) add(bottomLeft, topLeft);
    }
  }
  const lines: [number, number][][] = [];
  for (const [start, ends] of edges) {
    while (ends.length) {
      const line: [number, number][] = [];
      let at = start;
      do {
        line.push([at % (columns + 1), Math.floor(at / (columns + 1))]);
        at = edges.get(at)!.pop()!;
      } while (at !== start);
      lines.push(line);
    }
  }
  return lines;
};

/**
 * Where a species is in each season, as SVG paths on the world map. They are wider than the range, for it to clip them,
 * and leave out the cells away from it. `runs` is a line of `range-seasons.json`: `12.3s` is twelve cells away from the
 * range, then three of summer. The borders between the cells are smoothed.
 */
export const drawSeasons = (runs: string) => {
  const cells = [...runs.matchAll(/(\d*)([.yswp?])/g)].flatMap(([, length, letter]) =>
    Array<string>(Number(length || 1)).fill(letter!),
  );
  const [columns, rows] = [COLUMNS * FINER, ROWS * FINER];
  const fine = new Int8Array(columns * rows).fill(-1);
  const weights = LETTERS.map(() => 0);
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) / FINER - 0.5;
    const top = Math.floor(y);
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) / FINER - 0.5;
      const left = Math.floor(x);
      weights.fill(0);
      for (const [r, vertical] of [
        [top, top + 1 - y],
        [top + 1, y - top],
      ] as const) {
        for (const [c, horizontal] of [
          [left, left + 1 - x],
          [left + 1, x - left],
        ] as const) {
          const letter = LETTERS.indexOf(cells[r * COLUMNS + ((c + COLUMNS) % COLUMNS)] as Letter);
          if (letter >= 0) weights[letter]! += vertical * horizontal;
        }
      }
      const most = Math.max(...weights);
      if (most > 0) fine[row * columns + column] = weights.indexOf(most);
    }
  }
  const step = 180 / rows;
  return LETTERS.flatMap((letter, index) => {
    const lines = outline((column, row) => fine[row * columns + column] === index, columns, rows);
    if (!lines.length) return [];
    // Closed, as the lines of a polygon are.
    const polygon = lines.map(line =>
      [...line, line[0]!].map(([column, row]) => [column * step - 180, 90 - row * step] as const),
    );
    return [{ season: SEASONS[letter], path: worldPath([polygon], { tolerance: 3 }) }];
  });
};
