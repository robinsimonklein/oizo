// What the scripts of this folder share: asking politely, iNaturalist's ranges and GBIF's observations, on a grid of the
// world.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application; species ranges script)';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A request, tried again when the service is busy; null when there is nothing there. */
export const get = async url => {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(30_000),
    }).catch(error => ({ ok: false, status: error.message }));
    if (response.ok) return response;
    if ([204, 400, 403, 404].includes(response.status)) return null;
    if (attempt === 6) throw new Error(`${url} answered ${response.status}`);
    await wait(attempt * 2000);
  }
};

/** Goes through a list, a few at a time. */
export const each = async (list, atOnce, handle) => {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await handle(item);
    }),
  );
};

export const VERSIONS = Array.from({ length: 17 }, (_, index) => `2.${36 - index}`);
/** A range as iNaturalist published it in a version of its model: a list of polygons, null without one. */
export const publishedRange = async (taxon, version) => {
  const response = await get(
    `https://inaturalist-open-data.s3.amazonaws.com/geomodel/geojsons/${version}/${taxon}.geojson`,
  );
  if (!response) return null;
  const { geometry } = await response.json();
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
};

/** The grid: cells of 180/64° (about 2.8°), from the north-west. */
export const ROWS = 64;
export const COLUMNS = 128;
const FINE = 4;

/** How much of each cell a range covers, from 0 to 1. */
export const coverage = polygons => {
  const covered = new Float32Array(ROWS * COLUMNS);
  const step = 180 / ROWS / FINE;
  for (const polygon of polygons) {
    for (let line = 0; line < ROWS * FINE; line++) {
      const latitude = 90 - (line + 0.5) * step;
      const crossings = polygon
        .flatMap(ring =>
          ring.slice(1).flatMap(([x, y], index) => {
            const [fromX, fromY] = ring[index];
            return fromY > latitude !== y > latitude ? [fromX + ((latitude - fromY) / (y - fromY)) * (x - fromX)] : [];
          }),
        )
        .sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const first = Math.max(Math.ceil((crossings[i] + 180) / step - 0.5), 0);
        const last = Math.min(Math.floor((crossings[i + 1] + 180) / step - 0.5), COLUMNS * FINE - 1);
        for (let column = first; column <= last; column++) {
          covered[Math.floor(line / FINE) * COLUMNS + Math.floor(column / FINE)] += 1 / FINE ** 2;
        }
      }
    }
  }
  return covered;
};

/** GBIF's observations of a taxon in each cell, for some months or the whole year. */
export const observations = async (taxon, months = []) => {
  const counts = new Float32Array(ROWS * COLUMNS);
  const tiles = [0, 1, 2, 3].flatMap(x => [0, 1].map(y => [x, y]));
  await Promise.all(
    tiles.map(async ([x, y]) => {
      const params = [
        ['srs', 'EPSG:4326'],
        ['bin', 'square'],
        ['squareSize', 128],
        ['taxonKey', taxon],
        ['year', '2010,2026'],
        ...months.map(month => ['month', month]),
      ];
      const url = `https://api.gbif.org/v2/map/occurrence/adhoc/1/${x}/${y}.mvt?${new URLSearchParams(params)}`;
      const response = await get(url);
      if (!response) return;
      const layer = new VectorTile(new PbfReader(await response.arrayBuffer())).layers.occurrence;
      for (let i = 0; i < (layer?.length ?? 0); i++) {
        const feature = layer.feature(i);
        const corners = feature.loadGeometry()[0].slice(0, 4);
        const cell = axis => Math.floor((corners.reduce((sum, c) => sum + c[axis], 0) / 4 / layer.extent) * 32);
        const [column, row] = [cell('x'), cell('y')];
        // A tile overlaps its neighbors a little.
        if (column < 0 || column > 31 || row < 0 || row > 31) continue;
        counts[(y * 32 + row) * COLUMNS + x * 32 + column] += feature.properties.total;
      }
    }),
  );
  return counts;
};

/** The cells around one, itself included; the world is round. */
export const around = (cell, reach = 1) => {
  const [row, column] = [Math.floor(cell / COLUMNS), cell % COLUMNS];
  const cells = [];
  for (let r = Math.max(row - reach, 0); r <= Math.min(row + reach, ROWS - 1); r++) {
    for (let c = column - reach; c <= column + reach; c++) cells.push(r * COLUMNS + ((c + COLUMNS) % COLUMNS));
  }
  return cells;
};
/** The real size of a cell: they narrow towards the poles. */
export const cellArea = cell => Math.cos((((Math.floor(cell / COLUMNS) + 0.5) / ROWS) * 180 - 90) * (Math.PI / 180));
