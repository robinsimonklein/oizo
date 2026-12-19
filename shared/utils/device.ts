import { z } from 'zod';

/** `oizo`: the application's own server. `frigate`: Frigate's. `agent`: a device publishing on the broker. */
export const DEVICE_KINDS = ['oizo', 'frigate', 'agent'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** Topic the agents publish on, followed by `/<id>`. */
export const DEVICE_TOPIC = 'oizo/devices';
/** An agent's identifier, the last level of its topic. */
export const DEVICE_ID = /^[\w-]{1,64}$/;
/** Identifiers of the built-in devices: no agent takes them. */
export const RESERVED_DEVICE_IDS: readonly string[] = ['oizo', 'frigate'];
/** Anyone on the broker can publish: beyond this many agents, new ones are ignored. */
export const MAX_AGENT_DEVICES = 32;
/** Longest report read, in bytes. */
export const MAX_REPORT_SIZE = 4096;
/** Without a report for this long, a device is shown as offline. */
export const OFFLINE_AFTER = 3 * 60_000;
/** Measures are kept by the minute this long. */
export const MINUTE_RETENTION = 24 * 3600_000;
/** After that they are kept by slice of `TREND_SLICE`, this long. */
export const TREND_RETENTION = 7 * 24 * 3600_000;
export const TREND_SLICE = 10 * 60_000;
/** Most custom measures an agent can add to its report. */
export const MAX_CUSTOM_METRICS = 12;

/** Bytes used out of a total. */
export type Usage = { used: number; total: number };

/** A disk or a folder of a device. */
export type DeviceVolume = Usage & { name: string };

/** What a device says about itself. Every measurement is optional: a device gives what it has. */
export type DeviceReport = {
  /** Percentage of the whole machine, all cores together. */
  cpu?: number;
  /** Percentage of the memory in use. */
  memory?: number;
  /** Percentage of the main disk in use. */
  disk?: number;
  /** °C. */
  temperature?: number;
  memoryBytes?: Usage;
  diskBytes?: Usage;
  /** Seconds since the device (or Frigate) started. */
  uptime?: number;
  version?: string;
  volumes?: DeviceVolume[];
  /** Oizo's own share: CPU as a percentage of the machine, the rest in bytes. */
  own?: { cpu?: number; memory: number; database: number; media: number; queue?: number };
  /** Frigate's detectors: inference time in milliseconds. */
  detectors?: { name: string; inferenceSpeed?: number; temperature?: number }[];
  /** Frigate's graphics and neural processors. */
  gpus?: { name: string; usage?: number; temperature?: number }[];
  /**
   * Frames per second Frigate receives from each camera, those it runs detection on, and how many times it had to
   * connect to the camera again over the last hour.
   */
  cameras?: { name: string; fps: number; detectionFps?: number; reconnects?: number }[];
  /** Measures an agent adds to the usual ones, by name (see `CUSTOM_METRIC`). */
  custom?: Record<string, number>;
};

export type Device = {
  id: string;
  kind: DeviceKind;
  name: string;
  /** ISO date. */
  lastSeenAt: string;
  online: boolean;
  report: DeviceReport;
};

/**
 * What a device measures over time. `instance` tells apart what a device has several of: a detector, a camera.
 * Measures an agent adds itself are named `custom:<name>`.
 */
export type DeviceMetric = { name: string; instance: string; value: number };

/** One measure over time: `[time in milliseconds, value]`, from oldest to most recent. */
export type DeviceSeries = { name: string; instance: string; points: [number, number][] };

/** The name of a measure an agent adds to the usual ones. */
export const CUSTOM_METRIC = /^[a-z][\w.-]{0,31}$/;

const round = (value: number) => Math.round(value * 10) / 10;

/** The measures of a report that are kept over time. */
export const metricsOf = (report: DeviceReport): DeviceMetric[] => {
  const list: DeviceMetric[] = [];
  const add = (name: string, value: number | undefined, instance = '') => {
    if (value !== undefined && Number.isFinite(value)) list.push({ name, instance, value: round(value) });
  };

  add('cpu', report.cpu);
  add('memory', report.memory);
  add('disk', report.disk);
  add('temperature', report.temperature);
  add('ownCpu', report.own?.cpu);
  add('queue', report.own?.queue);
  for (const detector of report.detectors ?? []) add('inference', detector.inferenceSpeed, detector.name);
  for (const gpu of report.gpus ?? []) add('gpu', gpu.usage, gpu.name);
  for (const camera of report.cameras ?? []) add('fps', camera.fps, camera.name);
  for (const [name, value] of Object.entries(report.custom ?? {})) add(`custom:${name}`, value);
  return list;
};

/** Hours of history a chart can ask for. */
export const HISTORY_HOURS = [1, 24, 168] as const;

/** Whether a span of history is read from the measures by the minute (a day at most), or by slice of ten minutes. */
export const isFineHistory = (hours: number) => hours * 3600_000 <= MINUTE_RETENTION;

/**
 * Width of a slice of history, in milliseconds: a chart has about three hundred points at most whatever its span,
 * and a point per minute over an hour. Over a week, slices are whole numbers of the ten minutes that are kept.
 */
export const historySlice = (hours: number) => {
  const minutes = Math.max(1, Math.round((hours * 60) / 300));
  return isFineHistory(hours) ? minutes * 60_000 : Math.max(1, Math.round(minutes / 10)) * TREND_SLICE;
};

const usage = z
  .object({
    used: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
    total: z.number().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .refine(({ used, total }) => used <= total);

/** The JSON an agent publishes (see `examples/device-agent/README.md`). Unknown fields are ignored. */
export const agentReportSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  cpu: z.number().min(0).max(100).optional(),
  memory: usage.optional(),
  disk: usage.optional(),
  temperature: z.number().min(-50).max(150).optional(),
  uptime: z.number().min(0).max(1e10).optional(),
  /** Anything else an agent measures, by name: shown as a chart of its own. */
  metrics: z.record(z.string().regex(CUSTOM_METRIC), z.number().min(-1e12).max(1e12)).optional(),
});

export type AgentReport = z.infer<typeof agentReportSchema>;

/** A percentage with one decimal, or nothing when the total is unknown. */
export const percentOf = ({ used, total }: Usage) => (total > 0 ? Math.round((used / total) * 1000) / 10 : undefined);

/** An agent's message as a report: the percentages come from the bytes it gives. */
export const reportOfAgent = ({ cpu, memory, disk, temperature, uptime, metrics }: AgentReport): DeviceReport => ({
  ...(cpu !== undefined && { cpu }),
  ...(memory && { memory: percentOf(memory), memoryBytes: memory }),
  ...(disk && { disk: percentOf(disk), diskBytes: disk }),
  ...(temperature !== undefined && { temperature }),
  ...(uptime !== undefined && { uptime }),
  ...(metrics &&
    Object.keys(metrics).length && {
      custom: Object.fromEntries(Object.entries(metrics).slice(0, MAX_CUSTOM_METRICS)),
    }),
});
