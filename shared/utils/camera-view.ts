// Whether something hides or blurs a camera's view, judged against that camera's own clear days. No threshold is set
// on the image itself: what a clear view looks like depends on the camera, its stream and what it films.

/** Columns and rows the image is cut into: a drop or a fogged corner empties its cells, whatever the others hold. */
const COLUMNS = 8;
const ROWS = 6;

/**
 * How much fine detail a grey image holds: the spread of the Laplacian in each cell, averaged on a logarithmic scale.
 * The spread over the whole image would follow its busiest part, and miss a lens fogged on one side. One is added
 * since 8-bit levels cannot tell less than one apart.
 */
export const viewDetail = (grey: Uint8Array, width: number, height: number) => {
  const cells = Array.from({ length: COLUMNS * ROWS }, () => ({ sum: 0, squares: 0, count: 0 }));
  for (let y = 1; y < height - 1; y++) {
    const row = Math.floor((y * ROWS) / height) * COLUMNS;
    for (let x = 1; x < width - 1; x++) {
      const index = y * width + x;
      const value =
        4 * grey[index]! - grey[index - 1]! - grey[index + 1]! - grey[index - width]! - grey[index + width]!;
      const cell = cells[row + Math.floor((x * COLUMNS) / width)]!;
      cell.sum += value;
      cell.squares += value ** 2;
      cell.count++;
    }
  }
  const total = cells.reduce((sum, cell) => {
    if (!cell.count) return sum;
    const variance = Math.max(cell.squares / cell.count - (cell.sum / cell.count) ** 2, 0);
    return sum + Math.log(Math.sqrt(variance) + 1);
  }, 0);
  return total / cells.length;
};

/** The chance that a Student variable with `freedom` degrees (a whole number) goes beyond `t`, 0 or more. */
export const studentTail = (t: number, freedom: number) => {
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
 * The false alerts accepted: one a year for a camera whose days look alike. It is the only choice made here, and it is
 * about alerts, not images: how far below its clear days a view must fall follows from it, from how much those days
 * differ, and from how many are known.
 */
const FALSE_ALERT_CHANCE = 1 / 365;

/**
 * Whether a detail is too low to be one more clear day, given the lowest detail of each clear day known. It is a
 * one-sided prediction interval: with few days it asks for a much deeper fall, so no minimum number of days is needed
 * beyond the two it takes to see a difference.
 */
export const isObstructed = (detail: number, clearDays: number[]) => {
  const count = clearDays.length;
  if (count < 2) return false;
  const mean = clearDays.reduce((sum, value) => sum + value, 0) / count;
  const spread = Math.sqrt(clearDays.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (count - 1));
  // Days strictly identical are not a camera's view (a still image): they say nothing.
  if (!spread || detail >= mean) return false;
  return studentTail((mean - detail) / (spread * Math.sqrt(1 + 1 / count)), count - 1) < FALSE_ALERT_CHANCE;
};

/** What probably hides the view; the label of each is `camera.causes.<cause>`. */
export type ObstructionCause = 'snow' | 'rain' | 'fog' | 'frost' | 'condensation';

export type Obstruction = {
  /** ISO date. */
  since: string;
  /** Nothing when the weather explains nothing, or is not known. */
  cause: ObstructionCause | null;
};

type Weather = {
  temperature: number | null;
  humidity: number | null;
  precipitation: number | null;
  snowfall: number | null;
  weatherCode: number | null;
};

/** The temperature at which the air's water settles, in °C (Magnus formula, WMO coefficients). */
const dewPoint = (temperature: number, humidity: number) => {
  const gamma = Math.log(humidity / 100) + (17.62 * temperature) / (243.12 + temperature);
  return (243.12 * gamma) / (17.62 - gamma);
};

/** Hours rain takes to dry, and glass to warm up, at most. Only an order of magnitude: it words the alert, no more. */
const RECENT_HOURS = 3;

/**
 * What the weather of the hours before explains, oldest first. Snow stays, so it counts whenever it fell. Water settles
 * on the glass when the air's dew point reaches the glass's temperature: the glass, slow to warm up, is taken to be as
 * cold as the coldest of the last hours.
 */
export const probableCause = (before: Weather[]): ObstructionCause | null => {
  if (before.some(hour => (hour.snowfall ?? 0) > 0)) return 'snow';
  const hours = before.slice(-RECENT_HOURS);
  if (hours.some(hour => (hour.precipitation ?? 0) > 0)) return 'rain';
  const last = hours.at(-1);
  // WMO codes of fog, and of fog that leaves rime.
  if (last?.weatherCode === 45 || last?.weatherCode === 48) return 'fog';
  if (!last || last.temperature === null || !last.humidity) return null;
  const glass = Math.min(...hours.flatMap(hour => (hour.temperature === null ? [] : [hour.temperature])));
  if (dewPoint(last.temperature, last.humidity) < glass) return null;
  return glass < 0 ? 'frost' : 'condensation';
};
