import { and, asc, avg, count, eq, gte, lt, sql } from 'drizzle-orm';
import {
  agentReportSchema,
  type Device,
  DEVICE_ID,
  DEVICE_TOPIC,
  historySlice,
  type DeviceKind,
  type DeviceReport,
  type DeviceSample,
  MAX_AGENT_DEVICES,
  MAX_REPORT_SIZE,
  OFFLINE_AFTER,
  reportOfAgent,
  RESERVED_DEVICE_IDS,
  SAMPLE_RETENTION,
} from '../../shared/utils/device';
import { deviceSampleTable, deviceTable } from '../database/schema';
import { useDrizzle } from './drizzle';

const MINUTE = 60_000;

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
 * Keeps what a device just said: its last report, and one sample per minute at most. `false` when the device is one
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
    tx.insert(deviceSampleTable)
      .values({
        deviceId: id,
        time: new Date(Math.floor(now.getTime() / MINUTE) * MINUTE),
        cpu: report.cpu ?? null,
        memory: report.memory ?? null,
        disk: report.disk ?? null,
        temperature: report.temperature ?? null,
      })
      .onConflictDoNothing()
      .run();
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

/** A device's history over the last hours, averaged by slice, from oldest to most recent. */
export const deviceSamples = (id: string, hours: number, now = Date.now()): DeviceSample[] => {
  const slice = historySlice(hours);
  // Written into the query: a bound number is a real for SQLite, and the division would not round down.
  const width = sql.raw(String(slice));
  const start = sql<number>`${deviceSampleTable.time} / ${width} * ${width}`;
  return useDrizzle()
    .select({
      time: start,
      cpu: avg(deviceSampleTable.cpu).mapWith(Number),
      memory: avg(deviceSampleTable.memory).mapWith(Number),
      disk: avg(deviceSampleTable.disk).mapWith(Number),
      temperature: avg(deviceSampleTable.temperature).mapWith(Number),
    })
    .from(deviceSampleTable)
    .where(and(eq(deviceSampleTable.deviceId, id), gte(deviceSampleTable.time, new Date(now - hours * 3600_000))))
    .groupBy(start)
    .orderBy(asc(start))
    .all();
};

export const findDevice = (id: string) =>
  useDrizzle().select().from(deviceTable).where(eq(deviceTable.id, id)).get() ?? null;

/** Forgets a device and its history. It comes back if it reports again. */
export const deleteDevice = (id: string) => {
  useDrizzle().delete(deviceTable).where(eq(deviceTable.id, id)).run();
};

/** Deletes the samples beyond their retention. */
export const purgeSamples = (now = Date.now()) =>
  Number(
    useDrizzle()
      .delete(deviceSampleTable)
      .where(lt(deviceSampleTable.time, new Date(now - SAMPLE_RETENTION)))
      .run().changes,
  );
