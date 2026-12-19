import { z } from 'zod';
import { type DeviceReport, type DeviceVolume, percentOf } from '../../../shared/utils/device';
import { frigateEndpoint } from '../frigate';

// Frigate writes its figures as numbers or as text ("12.5", "40%", "-%"), depending on the version and the field.
const figure = z.union([z.number(), z.string()]).nullish();
const record = <T extends z.ZodType>(value: T) => z.record(z.string(), value).nullish();

// `GET /api/stats`, reduced to what is shown. Every part is optional: versions do not all give the same.
const statsSchema = z.object({
  cpu_usages: record(z.object({ cpu: figure, mem: figure }).loose()),
  gpu_usages: record(z.object({ gpu: figure, temp: figure }).loose()),
  npu_usages: record(z.object({ npu: figure, temp: figure }).loose()),
  detectors: record(z.object({ inference_speed: figure, temperature: figure }).loose()),
  cameras: record(z.object({ camera_fps: figure, detection_fps: figure, reconnects_last_hour: figure }).loose()),
  service: z
    .object({
      uptime: figure,
      version: z.string().nullish(),
      // In mebibytes. An unreadable folder is an empty object.
      storage: record(z.object({ total: figure, used: figure, mount_type: z.string().nullish() }).loose()),
      // Coral temperatures, up to Frigate 0.16: later versions give them per detector.
      temperatures: record(figure),
    })
    .loose()
    .nullish(),
});

/** A figure of Frigate as a number, or nothing for what is not one ("-%", "None"). */
const number = (value: unknown) => {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/%$/, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
};

const round = (value: number) => Math.round(value * 10) / 10;
const percent = (value: unknown) => {
  const parsed = number(value);
  return parsed === undefined ? undefined : round(Math.min(100, Math.max(0, parsed)));
};
const degrees = (value: unknown) => {
  const parsed = number(value);
  return parsed !== undefined && parsed > 0 && parsed < 150 ? round(parsed) : undefined;
};

const MEBIBYTE = 2 ** 20;
// Kept in memory, they say nothing of the disk.
const MEMORY_MOUNTS = new Set(['tmpfs', 'ramfs', 'devtmpfs']);

/** Frigate's statistics as a device report, or `null` for an answer that is not Frigate's. */
export const parseFrigateStats = (json: unknown): DeviceReport | null => {
  const parsed = statsSchema.safeParse(json);
  if (!parsed.success) return null;
  const { cpu_usages, gpu_usages, npu_usages, detectors, cameras, service } = parsed.data;

  const system = cpu_usages?.['frigate.full_system'];

  const volumes: DeviceVolume[] = [];
  let recordings: DeviceVolume | undefined;
  for (const [path, storage] of Object.entries(service?.storage ?? {})) {
    const total = number(storage.total);
    const used = number(storage.used);
    if (!total || used === undefined || MEMORY_MOUNTS.has(storage.mount_type ?? '')) continue;
    const volume = {
      name: path,
      used: Math.round(Math.min(used, total) * MEBIBYTE),
      total: Math.round(total * MEBIBYTE),
    };
    // Folders on the same disk give the same figures: one line is enough.
    if (volumes.some(other => other.used === volume.used && other.total === volume.total)) continue;
    volumes.push(volume);
    if (path.endsWith('/recordings')) recordings = volume;
  }
  // The recordings are what fills a Frigate.
  const main = recordings ?? volumes[0];

  const detectorList = Object.entries(detectors ?? {}).map(([name, detector]) => ({
    name,
    inferenceSpeed: number(detector.inference_speed),
    temperature: degrees(detector.temperature),
  }));
  const gpus = [
    ...Object.entries(gpu_usages ?? {}).map(([name, gpu]) => ({ name, usage: gpu.gpu, temp: gpu.temp })),
    ...Object.entries(npu_usages ?? {}).map(([name, npu]) => ({ name, usage: npu.npu, temp: npu.temp })),
  ]
    .map(({ name, usage, temp }) => ({ name, usage: percent(usage), temperature: degrees(temp) }))
    // Some are only named, with no figure.
    .filter(gpu => gpu.usage !== undefined || gpu.temperature !== undefined);

  // Frigate knows the temperature of what it computes with, never the processor's: the hottest is kept.
  const temperatures = [
    ...Object.values(service?.temperatures ?? {}).map(degrees),
    ...detectorList.map(detector => detector.temperature),
    ...gpus.map(gpu => gpu.temperature),
  ].filter(value => value !== undefined);

  const uptime = number(service?.uptime);
  const cpu = percent(system?.cpu);
  const memory = percent(system?.mem);

  return {
    ...(cpu !== undefined && { cpu }),
    ...(memory !== undefined && { memory }),
    ...(main && { disk: percentOf(main), diskBytes: { used: main.used, total: main.total } }),
    ...(temperatures.length && { temperature: Math.max(...temperatures) }),
    ...(uptime !== undefined && { uptime }),
    ...(service?.version && { version: service.version }),
    volumes,
    detectors: detectorList,
    gpus,
    cameras: Object.entries(cameras ?? {}).flatMap(([name, camera]) => {
      const fps = number(camera.camera_fps);
      if (fps === undefined) return [];
      const reconnects = number(camera.reconnects_last_hour);
      return [
        { name, fps, detectionFps: number(camera.detection_fps), ...(reconnects !== undefined && { reconnects }) },
      ];
    }),
  };
};

/** The state of Frigate and of its machine. Throws when Frigate does not answer, or answers something else. */
export const fetchFrigateStats = async (frigateUrl: string): Promise<DeviceReport> => {
  const response = await fetch(frigateEndpoint(frigateUrl, 'api/stats'), { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Frigate answered ${response.status}`);
  const report = parseFrigateStats(await response.json());
  if (!report) throw new Error('Frigate answered unreadable statistics');
  return report;
};
