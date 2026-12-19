import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_AGENT_DEVICES,
  metricsOf,
  MINUTE_RETENTION,
  OFFLINE_AFTER,
  TREND_RETENTION,
} from '../../shared/utils/device';
import { deviceMetricTable, deviceTrendTable } from '../../server/database/schema';
import {
  agentIdOf,
  deleteDevice,
  deviceHistory,
  listDevices,
  onDeviceReport,
  purgeMetrics,
  recordAgentMessage,
  recordReport,
} from '../../server/utils/devices';
import { useDrizzle } from '../../server/utils/drizzle';
import { parseFrigateStats } from '../../server/utils/monitor/frigate';
import { cpuPercent, hostReport, parseMeminfo } from '../../server/utils/monitor/host';
import { at, emptyDatabase } from '../helpers';

const GIGABYTE = 1024 ** 3;
const publish = (topic: string, message: unknown, seconds = 0) =>
  recordAgentMessage(topic, typeof message === 'string' ? message : JSON.stringify(message), at(seconds));
const metrics = (name: string) =>
  useDrizzle()
    .select()
    .from(deviceMetricTable)
    .all()
    .filter(row => row.name === name)
    .map(row => row.value);
const trends = () => useDrizzle().select().from(deviceTrendTable).all();

beforeEach(emptyDatabase);

describe("an agent's message", () => {
  it('names its device by the last level of its topic', () => {
    expect(agentIdOf('oizo/devices/camera-pi')).toBe('camera-pi');
    expect(agentIdOf('oizo/devices/camera_2')).toBe('camera_2');
  });

  it('is refused on another topic, or under an identifier it may not take', () => {
    for (const topic of [
      'frigate/events',
      'oizo/devices/',
      'oizo/devices/a/b',
      'oizo/devices/with space',
      'oizo/devices/oizo',
      'oizo/devices/frigate',
      `oizo/devices/${'a'.repeat(65)}`,
    ])
      expect(agentIdOf(topic)).toBeNull();
  });

  it('becomes a device with its percentages computed from the bytes', () => {
    expect(
      publish('oizo/devices/camera-pi', {
        name: 'Feeder camera',
        cpu: 23.5,
        memory: { used: 0.25 * GIGABYTE, total: 0.5 * GIGABYTE },
        disk: { used: 4 * GIGABYTE, total: 32 * GIGABYTE },
        temperature: 48.3,
        uptime: 86_400,
      }),
    ).toBe(true);

    const [device] = listDevices(at(10).getTime());
    expect(device).toMatchObject({
      id: 'camera-pi',
      kind: 'agent',
      name: 'Feeder camera',
      online: true,
      report: { cpu: 23.5, memory: 50, disk: 12.5, temperature: 48.3, uptime: 86_400 },
    });
    expect(device!.report.memoryBytes).toEqual({ used: 0.25 * GIGABYTE, total: 0.5 * GIGABYTE });
  });

  it('is named after its identifier when it gives no name, and gives only what it has', () => {
    publish('oizo/devices/shed', { temperature: 31 });

    expect(listDevices()[0]).toMatchObject({ name: 'shed', report: { temperature: 31 } });
    expect(metrics('temperature')).toEqual([31]);
    expect(metrics('cpu')).toEqual([]);
  });

  it('is ignored when it is not a plausible report', () => {
    for (const message of [
      'not json',
      '[]',
      { cpu: 140 },
      { cpu: '12' },
      { temperature: 900 },
      { memory: { used: 2, total: 1 } },
      { disk: { used: 1, total: 0 } },
      { name: 'x'.repeat(61) },
      { name: 'big', padding: 'x'.repeat(5000) },
    ])
      expect(publish('oizo/devices/camera-pi', message)).toBe(false);
    expect(listDevices()).toEqual([]);
  });

  it('is ignored beyond the number of agents allowed, without locking out the known ones', () => {
    for (let index = 0; index < MAX_AGENT_DEVICES; index++) publish(`oizo/devices/agent-${index}`, { cpu: 1 });

    expect(publish('oizo/devices/one-too-many', { cpu: 1 })).toBe(false);
    expect(publish('oizo/devices/agent-0', { cpu: 2 }, 60)).toBe(true);
    expect(listDevices()).toHaveLength(MAX_AGENT_DEVICES);
  });
});

describe('devices', () => {
  it('tells whoever follows them of each report kept', () => {
    const seen: string[] = [];
    const stop = onDeviceReport(device => seen.push(`${device.id} ${device.report.cpu} ${device.online}`));

    publish('oizo/devices/camera-pi', { cpu: 10 });
    publish('oizo/devices/camera-pi', { cpu: 140 });
    publish('oizo/devices/camera-pi', { cpu: 20 }, 5);
    stop();
    publish('oizo/devices/camera-pi', { cpu: 30 }, 10);

    expect(seen).toEqual(['camera-pi 10 true', 'camera-pi 20 true']);
  });

  it('keeps each measure once per minute, and the last report whatever the minute', () => {
    publish('oizo/devices/camera-pi', { cpu: 10 }, 0);
    publish('oizo/devices/camera-pi', { cpu: 20 }, 30);
    publish('oizo/devices/camera-pi', { cpu: 30 }, 60);

    expect(metrics('cpu')).toEqual([10, 30]);
    // The slice of ten minutes averages the two minutes, not the three reports.
    expect(trends().map(({ sum, count }) => [sum, count])).toEqual([[40, 2]]);
    expect(listDevices()[0]!.report.cpu).toBe(30);
  });

  it('shows a device offline once it has stopped reporting', () => {
    publish('oizo/devices/camera-pi', { cpu: 10 });

    expect(listDevices(at(0).getTime() + OFFLINE_AFTER - 1)[0]!.online).toBe(true);
    expect(listDevices(at(0).getTime() + OFFLINE_AFTER)[0]!.online).toBe(false);
  });

  it("lists the application's server, then Frigate's, then the agents by name", () => {
    publish('oizo/devices/zebra', { cpu: 1 });
    publish('oizo/devices/b', { name: 'Alpha', cpu: 1 });
    recordReport('frigate', 'frigate', 'Frigate', {}, at(0));
    recordReport('oizo', 'oizo', 'Oizo', {}, at(0));

    expect(listDevices().map(device => device.id)).toEqual(['oizo', 'frigate', 'b', 'zebra']);
  });

  it('averages the history by slice, one series per measure, leaving out what was not measured', () => {
    // Five-minute slices over a day: the first three minutes share one.
    publish('oizo/devices/camera-pi', { cpu: 10, temperature: 40 }, 0);
    publish('oizo/devices/camera-pi', { cpu: 20 }, 60);
    publish('oizo/devices/camera-pi', { cpu: 60 }, 120);
    publish('oizo/devices/camera-pi', { cpu: 50 }, 600);

    const history = deviceHistory('camera-pi', 24, at(900).getTime());
    expect(history).toEqual([
      {
        name: 'cpu',
        instance: '',
        points: [
          [at(0).getTime(), 30],
          [at(600).getTime(), 50],
        ],
      },
      { name: 'temperature', instance: '', points: [[at(0).getTime(), 40]] },
    ]);
    expect(deviceHistory('camera-pi', 24, at(25 * 3600).getTime())).toEqual([]);
  });

  it('reads a week from the slices of ten minutes, which outlive the minutes', () => {
    publish('oizo/devices/camera-pi', { cpu: 10 }, 0);
    publish('oizo/devices/camera-pi', { cpu: 30 }, 60);
    publish('oizo/devices/camera-pi', { cpu: 50 }, 3 * 3600);

    // Two days later the minutes are gone, the slices are still there.
    const later = at(0).getTime() + 2 * 24 * 3600_000;
    purgeMetrics(later);
    expect(metrics('cpu')).toEqual([]);
    expect(deviceHistory('camera-pi', 168, later)[0]).toEqual({
      name: 'cpu',
      instance: '',
      // Half-hour slices: the first two readings share one.
      points: [
        [at(0).getTime(), 20],
        [at(3 * 3600).getTime(), 50],
      ],
    });
  });

  it('tells apart what a device has several of, and keeps the measures an agent adds', () => {
    publish('oizo/devices/camera-pi', { cpu: 5, metrics: { fan_rpm: 1200, Bad: 3 } });
    expect(listDevices()).toHaveLength(0);

    publish('oizo/devices/camera-pi', { cpu: 5, metrics: { fan_rpm: 1200 } });
    expect(
      metricsOf({
        cameras: [
          { name: 'a', fps: 5.04 },
          { name: 'b', fps: 6 },
        ],
        detectors: [{ name: 'cpu1', inferenceSpeed: 9 }],
      }),
    ).toEqual([
      { name: 'inference', instance: 'cpu1', value: 9 },
      { name: 'fps', instance: 'a', value: 5 },
      { name: 'fps', instance: 'b', value: 6 },
    ]);
    expect(deviceHistory('camera-pi', 1, at(60).getTime()).map(item => item.name)).toEqual(['cpu', 'custom:fan_rpm']);
  });

  it('forgets a device with its history, and old measures by themselves', () => {
    publish('oizo/devices/camera-pi', { cpu: 10 }, 0);
    publish('oizo/devices/camera-pi', { cpu: 20 }, 3600);
    publish('oizo/devices/shed', { cpu: 10 }, 0);

    // The minutes of the first hour go after a day, the slices after a week.
    expect(purgeMetrics(at(1800).getTime() + MINUTE_RETENTION)).toBe(2);
    expect(metrics('cpu')).toEqual([20]);
    // The slices of the first hour (two devices), and the last minute that is now a week old.
    expect(purgeMetrics(at(1800).getTime() + TREND_RETENTION)).toBe(3);
    expect(trends().map(row => row.sum)).toEqual([20]);

    deleteDevice('camera-pi');
    expect(trends()).toEqual([]);
    expect(listDevices().map(device => device.id)).toEqual(['shed']);
  });
});

describe("the application's server", () => {
  it('measures the processor between two readings', () => {
    expect(cpuPercent({ busy: 100, total: 1000 }, { busy: 350, total: 2000 })).toBe(25);
    expect(cpuPercent({ busy: 100, total: 1000 }, { busy: 100, total: 1000 })).toBeUndefined();
  });

  it('counts as free the memory Linux can give back', () => {
    const meminfo = 'MemTotal:        8000000 kB\nMemFree:          500000 kB\nMemAvailable:    6000000 kB\n';
    expect(parseMeminfo(meminfo)).toEqual({ used: 2_000_000 * 1024, total: 8_000_000 * 1024 });
    expect(parseMeminfo('')).toBeUndefined();
  });

  it('reports its memory, and its own share of the machine', () => {
    hostReport(Date.now());
    const report = hostReport(Date.now() + 60_000);

    expect(report.memory).toBeGreaterThan(0);
    expect(report.own).toMatchObject({ database: expect.any(Number), media: 0 });
    expect(report.own!.memory).toBeGreaterThan(0);
    expect(report.own!.cpu).toBeGreaterThanOrEqual(0);
  });
});

describe("Frigate's statistics", () => {
  const stats = {
    cpu_usages: {
      'frigate.full_system': { cpu: '37.5', mem: '61.2' },
      '412': { cpu: '250.0', cpu_average: '12.0', mem: '3.1', cmdline: 'ffmpeg' },
    },
    gpu_usages: { 'rpi-v4l2m2m': { gpu: '-%', mem: '-%' } },
    detectors: { coral: { inference_speed: 9.87, detection_start: 0, pid: 300, temperature: 51.24 } },
    cameras: {
      feeder: { camera_fps: 5.02, detection_fps: 1.3, process_fps: 5, pid: 400, reconnects_last_hour: 3 },
    },
    service: {
      uptime: 172_800,
      version: '0.18.4-abc',
      latest_version: '0.18.4',
      storage: {
        '/media/frigate/recordings': { total: 100_000, used: 80_000, free: 20_000, mount_type: 'ext4' },
        '/media/frigate/clips': { total: 100_000, used: 80_000, free: 20_000, mount_type: 'ext4' },
        '/tmp/cache': { total: 500, used: 499, free: 1, mount_type: 'tmpfs' },
        '/dev/shm': { total: 256, used: 100, free: 156, mount_type: 'tmpfs' },
      },
    },
  };

  it('give the machine, its recordings disk, the detector and the cameras', () => {
    expect(parseFrigateStats(stats)).toEqual({
      cpu: 37.5,
      memory: 61.2,
      disk: 80,
      diskBytes: { used: 80_000 * 2 ** 20, total: 100_000 * 2 ** 20 },
      temperature: 51.2,
      uptime: 172_800,
      version: '0.18.4-abc',
      volumes: [{ name: '/media/frigate/recordings', used: 80_000 * 2 ** 20, total: 100_000 * 2 ** 20 }],
      detectors: [{ name: 'coral', inferenceSpeed: 9.87, temperature: 51.2 }],
      gpus: [],
      cameras: [{ name: 'feeder', fps: 5.02, detectionFps: 1.3, reconnects: 3 }],
    });
  });

  it('read the Coral temperature where older versions put it', () => {
    const report = parseFrigateStats({ service: { temperatures: { apex_0: 47.8 } } });
    expect(report?.temperature).toBe(47.8);
  });

  it('are read even when nearly empty, and refused when they are not statistics', () => {
    expect(parseFrigateStats({})).toEqual({ volumes: [], detectors: [], gpus: [], cameras: [] });
    expect(parseFrigateStats({ service: { storage: { '/media/frigate/recordings': {} } } })?.volumes).toEqual([]);
    expect(parseFrigateStats('Not found')).toBeNull();
    expect(parseFrigateStats({ cameras: [] })).toBeNull();
  });
});
