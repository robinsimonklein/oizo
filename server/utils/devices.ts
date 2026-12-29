import { and, asc, count, eq, gte, lt, sql } from 'drizzle-orm';
import {
  agentReportSchema,
  type Device,
  DEVICE_ID,
  DEVICE_TOPIC,
  historySlice,
  isFineHistory,
  metricsOf,
  MINUTE_RETENTION,
  type DeviceKind,
  type DeviceReport,
  type DeviceSeries,
  MAX_AGENT_DEVICES,
  MAX_REPORT_SIZE,
  OFFLINE_AFTER,
  reportOfAgent,
  RESERVED_DEVICE_IDS,
  TREND_RETENTION,
  TREND_SLICE,
} from '../../shared/utils/device';
import { deviceMetricTable, deviceTable, deviceTrendTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { MINUTE } from '../../shared/utils/time';

type DeviceRow = typeof deviceTable.$inferSelect;

const toDevice = (device: DeviceRow, now: number): Device => ({
  id: device.id,
  kind: device.kind,
  name: device.name,
  lastSeenAt: device.lastSeenAt.toISOString(),
  online: now - device.lastSeenAt.getTime() < OFFLINE_AFTER,
  report: device.latest,
});

// Screens that follow the devices live (`server/api/devices/events.get.ts`).
const listeners = new Set<(_device: Device) => void>();

/** Calls `listener` with each device that reports, until the returned function is called. */
export const onDeviceReport = (listener: (_device: Device) => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * Keeps what a device just said: its last report, and each measure once per minute at most, by the minute for a day
 * and averaged by slice of ten minutes for a week. `false` when the device is one
 * agent too many and was ignored.
 */
export const recordReport = (id: string, kind: DeviceKind, name: string, report: DeviceReport, now = new Date()) => {
  const kept = useDrizzle().transaction(tx => {
    const known = tx.select({ id: deviceTable.id }).from(deviceTable).where(eq(deviceTable.id, id)).get();
    if (!known && kind === 'agent') {
      const agents = tx.select({ total: count() }).from(deviceTable).where(eq(deviceTable.kind, 'agent')).get();
      if ((agents?.total ?? 0) >= MAX_AGENT_DEVICES) return false;
    }

    tx.insert(deviceTable)
      .values({ id, kind, name, lastSeenAt: now, latest: report, createdAt: now })
      .onConflictDoUpdate({ target: deviceTable.id, set: { kind, name, lastSeenAt: now, latest: report } })
      .run();
    const minute = Math.floor(now.getTime() / MINUTE) * MINUTE;
    const slice = Math.floor(now.getTime() / TREND_SLICE) * TREND_SLICE;
    for (const { name, instance, value } of metricsOf(report)) {
      const written = tx
        .insert(deviceMetricTable)
        .values({ deviceId: id, name, instance, time: new Date(minute), value })
        .onConflictDoNothing()
        .run();
      // A second report within the minute does not count twice in the slice.
      if (!written.changes) continue;
      tx.insert(deviceTrendTable)
        .values({ deviceId: id, name, instance, time: new Date(slice), sum: value, count: 1 })
        .onConflictDoUpdate({
          target: [deviceTrendTable.deviceId, deviceTrendTable.name, deviceTrendTable.instance, deviceTrendTable.time],
          set: { sum: sql`${deviceTrendTable.sum} + ${value}`, count: sql`${deviceTrendTable.count} + 1` },
        })
        .run();
    }
    return true;
  });

  if (kept) {
    const device = toDevice({ id, kind, name, lastSeenAt: now, latest: report, createdAt: now }, now.getTime());
    for (const listener of listeners) listener(device);
  }
  return kept;
};

/** The device an agent's topic names, or `null` for another topic or an identifier it may not take. */
export const agentIdOf = (topic: string) => {
  if (!topic.startsWith(`${DEVICE_TOPIC}/`)) return null;
  const id = topic.slice(DEVICE_TOPIC.length + 1);
  return DEVICE_ID.test(id) && !RESERVED_DEVICE_IDS.includes(id) ? id : null;
};

/**
 * Keeps an agent's message. Anyone on the broker can publish one: what is not a plausible report is ignored. `true`
 * when the message was kept.
 */
export const recordAgentMessage = (topic: string, payload: Buffer | string, now = new Date()) => {
  const id = agentIdOf(topic);
  if (!id || payload.length > MAX_REPORT_SIZE) return false;

  let json: unknown;
  try {
    json = JSON.parse(payload.toString());
  } catch {
    return false;
  }
  const message = agentReportSchema.safeParse(json);
  if (!message.success) return false;

  return recordReport(id, 'agent', message.data.name ?? id, reportOfAgent(message.data), now);
};

const KIND_ORDER: Record<DeviceKind, number> = { oizo: 0, frigate: 1, agent: 2 };

/** Every device: the application's server, Frigate's, then the agents by name. */
export const listDevices = (now = Date.now()): Device[] =>
  useDrizzle()
    .select()
    .from(deviceTable)
    .all()
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name))
    .map(device => toDevice(device, now));

/**
 * A device's measures over the last hours, averaged by slice of `historySlice(hours)`, one series per measure and
 * instance. A day or less comes from the minutes, a week from the slices of ten minutes.
 */
export const deviceHistory = (id: string, hours: number, now = Date.now()): DeviceSeries[] => {
  const db = useDrizzle();
  const from = new Date(now - hours * 3600_000);
  // Written into the query: a bound number is a real for SQLite, and the division would not round down.
  const width = sql.raw(String(historySlice(hours)));

  const table = isFineHistory(hours) ? deviceMetricTable : deviceTrendTable;
  const start = sql<number>`${table.time} / ${width} * ${width}`;
  const total = isFineHistory(hours)
    ? sql<number>`avg(${deviceMetricTable.value})`
    : sql<number>`sum(${deviceTrendTable.sum}) / sum(${deviceTrendTable.count})`;

  const rows = db
    .select({ name: table.name, instance: table.instance, time: start, value: total.mapWith(Number) })
    .from(table)
    .where(and(eq(table.deviceId, id), gte(table.time, from)))
    .groupBy(table.name, table.instance, start)
    .orderBy(asc(table.name), asc(table.instance), asc(start))
    .all();

  const series: DeviceSeries[] = [];
  for (const { name, instance, time, value } of rows) {
    let current = series.at(-1);
    if (current?.name !== name || current.instance !== instance) {
      current = { name, instance, points: [] };
      series.push(current);
    }
    current.points.push([time, Math.round(value * 10) / 10]);
  }
  return series;
};

export const findDevice = (id: string) =>
  useDrizzle().select().from(deviceTable).where(eq(deviceTable.id, id)).get() ?? null;

/** Forgets a device and its history. It comes back if it reports again. */
export const deleteDevice = (id: string) => {
  useDrizzle().delete(deviceTable).where(eq(deviceTable.id, id)).run();
};

/** Deletes the measures beyond their retention. */
export const purgeMetrics = (now = Date.now()) => {
  const db = useDrizzle();
  const minutes = db
    .delete(deviceMetricTable)
    .where(lt(deviceMetricTable.time, new Date(now - MINUTE_RETENTION)))
    .run().changes;
  const trends = db
    .delete(deviceTrendTable)
    .where(lt(deviceTrendTable.time, new Date(now - TREND_RETENTION)))
    .run().changes;
  return Number(minutes) + Number(trends);
};
