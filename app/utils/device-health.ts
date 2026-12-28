import type { Device } from '../../shared/utils/device';
import { DEVICE_CHARTS, levelOf } from './device-charts';

/** The measures a device's card sums it up with, in order. */
export const KEY_MEASURES = ['cpu', 'memory', 'temperature', 'disk'] as const;
export type KeyMeasure = (typeof KEY_MEASURES)[number];

export type DeviceProblem = { id: 'offline' } | { id: Exclude<KeyMeasure, 'cpu'>; value: number };

/** How far a measure is from what a device can take. Never the processor: a busy minute is what it is there for. */
export const healthOf = (measure: KeyMeasure, value: number) =>
  measure === 'cpu'
    ? undefined
    : levelOf(
        DEVICE_CHARTS.find(chart => chart.id === measure)!,
        value,
      );

/** What needs someone on a device. Offline, its last figures say nothing of now. */
export const deviceProblems = ({ online, report }: Pick<Device, 'online' | 'report'>): DeviceProblem[] => {
  if (!online) return [{ id: 'offline' }];
  return KEY_MEASURES.flatMap(id => {
    const value = report[id];
    return id !== 'cpu' && value !== undefined && healthOf(id, value) === 'error' ? [{ id, value }] : [];
  });
};
