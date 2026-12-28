import { historySlice, OFFLINE_AFTER } from '../../shared/utils/device';

/** How the values of a chart are written. */
export type ChartUnit = 'percent' | 'degrees' | 'milliseconds' | 'fps' | 'count' | 'plain';

/**
 * A chart of the System screen: one or more measures of a device (`metricsOf`), as the series of one plot. A series
 * per measure when it has no instance, per instance otherwise (a camera, a detector). The label of a measure is
 * `system.metric.<name>`; the ones an agent adds are named by the agent.
 */
export type DeviceChart = {
  id: string;
  /** Measures plotted, in order. */
  names: string[];
  unit: ChartUnit;
  /** Percentage from which the latest value turns to a warning, then to an error. */
  tone?: [warning: number, error: number];
  /** A slow measure: a figure, and a chart only over a week. */
  slow?: boolean;
};

export const DEVICE_CHARTS: DeviceChart[] = [
  { id: 'cpu', names: ['cpu', 'ownCpu'], unit: 'percent', tone: [80, 95] },
  { id: 'memory', names: ['memory'], unit: 'percent', tone: [85, 95] },
  // A Raspberry Pi slows itself down from 80 °C.
  { id: 'temperature', names: ['temperature'], unit: 'degrees', tone: [70, 80] },
  { id: 'disk', names: ['disk'], unit: 'percent', tone: [80, 92], slow: true },
  { id: 'queue', names: ['queue'], unit: 'count' },
  { id: 'inference', names: ['inference'], unit: 'milliseconds' },
  { id: 'gpu', names: ['gpu'], unit: 'percent' },
  { id: 'fps', names: ['fps'], unit: 'fps' },
];

/** Whether a value of a chart's first measure is one to watch, or already too much. */
export const levelOf = ({ tone }: DeviceChart, value: number) => {
  if (!tone || value < tone[0]) return undefined;
  return value < tone[1] ? 'warning' : 'error';
};

/** The charts a set of measures calls for: the usual ones that have data, then one per custom measure. */
export const chartsFor = (names: Iterable<string>): DeviceChart[] => {
  const present = new Set(names);
  return [
    ...DEVICE_CHARTS.filter(chart => chart.names.some(name => present.has(name))),
    ...[...present]
      .filter(name => name.startsWith('custom:'))
      .sort()
      .map<DeviceChart>(name => ({ id: name, names: [name], unit: 'plain' })),
  ];
};

/**
 * The slices of time a chart shows, oldest first: all those of its span up to now, measured or not, so that its scale
 * stays true from the first measure on. A hole too short for the device to be offline (a restart, a late report) is
 * closed rather than drawn, and so is the current slice until something is measured in it.
 */
export const chartTimes = (measured: Iterable<number>, hours: number, now: number) => {
  const width = historySlice(hours);
  const known = new Set(measured);
  // The server's clock can be ahead of the browser's.
  const last = Math.max(Math.floor(now / width) * width, ...known);
  const first = last - hours * 3600_000 + width;

  const times: number[] = [];
  let hole: number[] = [];
  for (let time = first; time <= last; time += width) {
    if (!known.has(time)) {
      hole.push(time);
      continue;
    }
    const short = times.length > 0 && hole.length * width < OFFLINE_AFTER;
    times.push(...(short ? [] : hole), time);
    hole = [];
  }
  const late = times.length > 0 && (hole.length === 1 || hole.length * width < OFFLINE_AFTER);
  return late ? times : [...times, ...hole];
};
