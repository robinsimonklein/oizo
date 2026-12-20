import { z } from 'zod';

// How much is left in a feeder's seed reserve, from a zone of the camera's image that holds nothing but seeds when the
// reserve is full. Nothing is assumed of what an empty one looks like: each part of the zone is only compared with what
// it was when full. No threshold is set on the image itself, since it depends on the camera, the feeder and the seeds.

const DAY = 24 * 3600 * 1000;

/** Columns and rows the zone is cut into: the share of them that still looks full is the level. */
const GRID = 4;
/** Columns and rows the whole image is cut into, to know how clear the view is around the zone. */
const VIEW_COLUMNS = 8;
const VIEW_ROWS = 6;
/** Width images are measured at (smaller ones are left as they are). */
export const RESERVE_IMAGE_WIDTH = 640;
/**
 * The smallest zone, in shares of the image: each of its parts then spans at least 8 pixels of a 16:9 image. Video and
 * JPEG are compressed by blocks of 8 pixels, so below that the measure would be about the compression.
 */
export const MIN_ZONE = { width: (8 * GRID) / RESERVE_IMAGE_WIDTH, height: (8 * GRID) / 360 };

const share = z.number().min(0).max(1);
/** Where the seeds are in the image, in shares of its width and height, whatever its resolution. */
export const reserveZoneSchema = z
  .object({ x: share, y: share, width: share.min(MIN_ZONE.width), height: share.min(MIN_ZONE.height) })
  // Rounding in the browser may go a hair over the edge.
  .refine(zone => zone.x + zone.width <= 1.001 && zone.y + zone.height <= 1.001);
export type ReserveZone = z.infer<typeof reserveZoneSchema>;

/**
 * - `learning`: what the full reserve looks like is not known well enough yet;
 * - `unreadable`: after a whole day, seeds cannot be told from a plain surface in this zone;
 * - `low`: at the pace it went down since it was filled, it will be empty within a day.
 */
export type ReserveState = 'learning' | 'unreadable' | 'ok' | 'low' | 'empty';

export type Reserve = {
  zone: ReserveZone;
  state: ReserveState;
  /** Share of the zone that still looks full, 0 to 1. Nothing while learning. */
  level: number | null;
  /** ISO date. */
  filledAt: string;
};

/** Fine detail (logarithm), then red and blue against green (logarithms), of one part of an image. */
type Cell = [detail: number, red: number, blue: number];

export type ReserveView = {
  /** The parts of the zone, their colors relative to the rest of the image: the light's own color cancels out. */
  cells: Cell[];
  /** Detail of the image around the zone. */
  around: number;
  /** Detail of its plainest part: what a surface without any texture gives with this camera, in this light. */
  plain: number;
};

type Image = { data: Uint8Array; width: number; height: number; channels: number };
type Box = { left: number; top: number; right: number; bottom: number };

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The spread of the Laplacian (as detail) and the mean colors of a part of an image. */
const measure = ({ data, width, height, channels }: Image, { left, top, right, bottom }: Box): Cell => {
  const grey = (index: number) => 0.299 * data[index]! + 0.587 * data[index + 1]! + 0.114 * data[index + 2]!;
  const row = width * channels;
  let sum = 0;
  let squares = 0;
  let count = 0;
  const colors = [0, 0, 0];
  for (let y = Math.max(top, 1); y < Math.min(bottom, height - 1); y++) {
    for (let x = Math.max(left, 1); x < Math.min(right, width - 1); x++) {
      const at = y * row + x * channels;
      const value = 4 * grey(at) - grey(at - channels) - grey(at + channels) - grey(at - row) - grey(at + row);
      sum += value;
      squares += value ** 2;
      count++;
      for (let color = 0; color < 3; color++) colors[color]! += data[at + color]!;
    }
  }
  if (!count) return [0, 0, 0];
  const spread = Math.sqrt(Math.max(squares / count - (sum / count) ** 2, 0));
  // One is added since 8-bit levels cannot tell less than one apart.
  const [red, green, blue] = colors.map(total => Math.log(total / count + 1)) as [number, number, number];
  return [Math.log(spread + 1), red - green, blue - green];
};

/** The parts of a box cut into a grid, row by row. */
const split = (box: Box, columns: number, rows: number): Box[] =>
  Array.from({ length: columns * rows }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = (step: number) => Math.round(box.left + ((box.right - box.left) * step) / columns);
    const y = (step: number) => Math.round(box.top + ((box.bottom - box.top) * step) / rows);
    return { left: x(column), right: x(column + 1), top: y(row), bottom: y(row + 1) };
  });

/** What an RGB image says of the zone and of the rest of the view. */
export const reserveView = (image: Image, zone: ReserveZone): ReserveView => {
  const { width, height } = image;
  const box = {
    left: zone.x * width,
    top: zone.y * height,
    right: (zone.x + zone.width) * width,
    bottom: (zone.y + zone.height) * height,
  };
  const all = split({ left: 0, top: 0, right: width, bottom: height }, VIEW_COLUMNS, VIEW_ROWS);
  const outside = all.filter(
    cell => cell.right <= box.left || cell.left >= box.right || cell.bottom <= box.top || cell.top >= box.bottom,
  );
  // A zone over the whole image leaves nothing around it.
  const around = (outside.length ? outside : all).map(cell => measure(image, cell));
  const red = average(around.map(cell => cell[1]));
  const blue = average(around.map(cell => cell[2]));
  return {
    cells: split(box, GRID, GRID).map(cell => {
      const measured = measure(image, cell);
      return [measured[0], measured[1] - red, measured[2] - blue];
    }),
    around: average(around.map(cell => cell[0])),
    plain: Math.min(...around.map(cell => cell[0])),
  };
};

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/** The median of several readings, measure by measure: a bird in front of the seeds for a moment leaves no trace. */
export const typicalView = (views: ReserveView[]): ReserveView => ({
  cells: views[0]!.cells.map(
    (_, cell) => [0, 1, 2].map(index => median(views.map(view => view.cells[cell]![index]!))) as Cell,
  ),
  around: median(views.map(view => view.around)),
  plain: median(views.map(view => view.plain)),
});

/** The chance that a Student variable with `freedom` degrees (a whole number) goes beyond `t`, 0 or more. */
const studentTail = (t: number, freedom: number) => {
  // Closed form for whole degrees of freedom (Abramowitz and Stegun, 26.7.3 and 26.7.4).
  const angle = Math.atan(t / Math.sqrt(freedom));
  const cosine = Math.cos(angle);
  const odd = freedom % 2 === 1;
  let term = odd ? cosine : 1;
  let sum = freedom === 1 ? 0 : term;
  for (let k = odd ? 3 : 2; k < freedom; k += 2) {
    term *= ((k - 1) / k) * cosine ** 2;
    sum += term;
  }
  const within = odd ? (2 / Math.PI) * (angle + Math.sin(angle) * sum) : Math.sin(angle) * sum;
  return (1 - within) / 2;
};

/**
 * The false alerts accepted: one a year. It is the only choice made here, and it is about alerts, not images: how much
 * a part of the zone must change follows from it, from how much that part varies over a day while full, and from how
 * many hours of it are known.
 */
const FALSE_ALERT_CHANCE = 1 / 365;

/** What the full reserve looks like, by hour of the day. */
export type FullViews = Map<number, ReserveView>;

export type Verdict =
  /** Too few hours known to compare anything. */
  | { kind: 'unknown' }
  /** The whole view lost its detail (condensation, drops, broken image): it says nothing of the seeds. */
  | { kind: 'hidden' }
  | {
      kind: 'read';
      /** For each part: whether an empty one could be told from a full one. */
      readable: boolean[];
      /** Whether it lost the texture of seeds. */
      lost: boolean[];
      /** Whether it has another color. Direct sun does that too for an hour or two: only a lasting change counts. */
      recolored: boolean[];
    };

/** Hours between two hours of the day, across midnight. */
const hoursApart = (a: number, b: number) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));

/** Whether a gap is too wide for one more of the same values: a one-sided prediction interval. */
const isBeyond = (gap: number, values: number[], chance: number) => {
  if (values.length < 2) return false;
  const mean = average(values);
  const spread = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
  // Values strictly identical are not a camera's view (a still image): they say nothing.
  if (!spread || gap <= 0) return false;
  return studentTail(gap / (spread * Math.sqrt(1 + 1 / values.length)), values.length - 1) < chance;
};

/**
 * The hours learned with a clear view: one that had much less detail than all the others (fog, dawn, broken image) would
 * make any change of the seeds look ordinary. The worst goes first, then the others are looked at without it.
 */
const clearHours = (full: FullViews) => {
  let hours = [...full];
  while (hours.length > 2) {
    const worst = hours.reduce((low, item) => (item[1].around < low[1].around ? item : low));
    const others = hours.filter(item => item !== worst);
    const around = others.map(item => item[1].around);
    if (!isBeyond(average(around) - worst[1].around, around, FALSE_ALERT_CHANCE)) break;
    hours = others;
  }
  return hours;
};

/**
 * Compares a view with the full reserve at the closest hour known. The spread is that of the same part over the hours
 * of the day, which covers more changes of light than there are between two days at the same hour.
 */
export const judgeReserve = (view: ReserveView, hour: number, full: FullViews): Verdict => {
  const clear = clearHours(full);
  if (clear.length < 2) return { kind: 'unknown' };
  const hours = clear.map(item => item[1]);
  const reference = clear.reduce((best, item) =>
    hoursApart(item[0], hour) < hoursApart(best[0], hour) ? item : best,
  )[1];

  const around = hours.map(item => item.around);
  if (isBeyond(reference.around - view.around, around, FALSE_ALERT_CHANCE)) return { kind: 'hidden' };

  // Shared between the tests of a day: three measures, each hour. The parts are not counted, as they fail together.
  const chance = FALSE_ALERT_CHANCE / (hours.length * 3);
  const each = (test: (_cell: Cell, _full: Cell, _index: number) => boolean) =>
    view.cells.map((cell, index) => test(cell, reference.cells[index]!, index));
  const usual = (index: number, measured: 0 | 1 | 2) => hours.map(item => item.cells[index]![measured]);
  return {
    kind: 'read',
    readable: each((_, cell, index) => isBeyond(cell[0] - reference.plain, usual(index, 0), chance)),
    lost: each((cell, known, index) => isBeyond(known[0] - cell[0], usual(index, 0), chance)),
    // Either way, hence half the chance on each side.
    recolored: each((cell, known, index) =>
      ([1, 2] as const).some(color => isBeyond(Math.abs(cell[color] - known[color]), usual(index, color), chance / 2)),
    ),
  };
};

/**
 * What a level means, at `at`, for a reserve filled at `filledAt`. Low is not a level but a delay: `1 - level` went in
 * so many days, so what is left lasts less than one more. A pace needs a day to be known: birds do not eat at night.
 */
export const reserveStateOf = (level: number, filledAt: Date, at: Date): ReserveState => {
  if (level <= 0) return 'empty';
  const days = (at.getTime() - filledAt.getTime()) / DAY;
  return days >= 1 && level * days <= 1 - level ? 'low' : 'ok';
};
