import { readdirSync, readFileSync, statfsSync, statSync } from 'node:fs';
import { cpus, freemem, totalmem, uptime } from 'node:os';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { type DeviceReport, type DeviceVolume, percentOf, type Usage } from '../../../shared/utils/device';
import { cacheDir, dataDir } from '../dirs';
import { identificationQueue } from '../identification';
import { mediaDir, mediaUsage } from '../media-store';

/** Processor time since start-up, all cores together: what was spent working, and the whole. */
export type CpuTimes = { busy: number; total: number };

export const cpuTimes = (): CpuTimes => {
  let busy = 0;
  let total = 0;
  for (const { times } of cpus()) {
    const all = times.user + times.nice + times.sys + times.irq + times.idle;
    total += all;
    busy += all - times.idle;
  }
  return { busy, total };
};

/** Percentage of the machine in use between two readings, or nothing when no time went by. */
export const cpuPercent = (before: CpuTimes, after: CpuTimes) => {
  const total = after.total - before.total;
  if (total <= 0) return undefined;
  return Math.min(100, Math.max(0, Math.round(((after.busy - before.busy) / total) * 1000) / 10));
};

/**
 * Memory in use out of `/proc/meminfo`'s text. What Linux can give back at once (caches) counts as free, as `free`
 * and `htop` do. Nothing for a text that is not it.
 */
export const parseMeminfo = (text: string): Usage | undefined => {
  const value = (name: string) => {
    const match = text.match(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm'));
    return match ? Number(match[1]) * 1024 : undefined;
  };
  const total = value('MemTotal');
  const available = value('MemAvailable');
  return total && available !== undefined ? { used: Math.max(0, total - available), total } : undefined;
};

const read = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
};

const memory = (): Usage =>
  parseMeminfo(read('/proc/meminfo') ?? '') ?? { used: totalmem() - freemem(), total: totalmem() };

/**
 * The hottest of the machine's thermal sensors, in °C. A virtual machine has none, and the processor's sensor is
 * not always the first one.
 */
const temperature = (root = '/sys/class/thermal') => {
  let zones: string[];
  try {
    zones = readdirSync(root).filter(name => name.startsWith('thermal_zone'));
  } catch {
    return undefined;
  }
  const values = zones
    .map(zone => Number(read(`${root}/${zone}/temp`)) / 1000)
    .filter(value => Number.isFinite(value) && value > 0 && value < 150);
  return values.length ? Math.round(Math.max(...values) * 10) / 10 : undefined;
};

/** The disks holding the application's folders, one entry per disk. */
const volumes = () => {
  const seen = new Set<number>();
  const result: DeviceVolume[] = [];
  for (const [name, path] of [
    ['data', dataDir()],
    ['media', mediaDir()],
    ['cache', cacheDir()],
  ] as const) {
    try {
      const { dev } = statSync(path);
      if (seen.has(dev)) continue;
      seen.add(dev);
      const { blocks, bavail, bsize } = statfsSync(path);
      if (blocks > 0) result.push({ name, used: (blocks - bavail) * bsize, total: blocks * bsize });
    } catch {
      // A folder that does not exist yet says nothing.
    }
  }
  return result;
};

const fileSize = (path: string) => {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
};

// The media folder is walked file by file: its size is only read again every quarter of an hour.
const MEDIA_SIZE_TTL = 15 * 60_000;
let mediaSize: { value: number; at: number } | undefined;
const cachedMediaSize = (now: number) => {
  if (!mediaSize || now - mediaSize.at >= MEDIA_SIZE_TTL) mediaSize = { value: mediaUsage().size, at: now };
  return mediaSize.value;
};

const ownTime = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

// The previous readings: a percentage is what happened since. The first ones are taken when the application starts,
// so that its first report already has one.
let previous = {
  times: cpuTimes(),
  own: ownTime(),
  at: Date.now(),
};

/** The state of the server the application runs on, and the application's own share of it. */
export const hostReport = (now = Date.now()): DeviceReport => {
  const times = cpuTimes();
  const own = ownTime();
  const last = previous;
  previous = { times, own, at: now };

  const memoryBytes = memory();
  const disks = volumes();
  // The fullest disk is the one to watch.
  const main = disks.reduce<DeviceVolume | undefined>(
    (fullest, disk) => (!fullest || disk.used / disk.total > fullest.used / fullest.total ? disk : fullest),
    undefined,
  );
  const elapsed = now - last.at;
  const dbFile = String(useRuntimeConfig().dbFileName);
  const heat = temperature();

  return {
    cpu: cpuPercent(last.times, times),
    memory: percentOf(memoryBytes),
    memoryBytes,
    ...(main && { disk: percentOf(main), diskBytes: { used: main.used, total: main.total } }),
    ...(heat !== undefined && { temperature: heat }),
    uptime: Math.round(uptime()),
    version: String(useRuntimeConfig().public?.version ?? '') || undefined,
    volumes: disks,
    own: {
      // Share of the whole machine, as the device's own percentage.
      ...(elapsed > 0 && {
        cpu: Math.min(100, Math.round(((own - last.own) / (elapsed * cpus().length)) * 1000) / 10),
      }),
      memory: process.memoryUsage().rss,
      database: fileSize(dbFile) + fileSize(`${dbFile}-wal`),
      media: cachedMediaSize(now),
      queue: identificationQueue(),
    },
  };
};
