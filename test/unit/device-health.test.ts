import { describe, expect, it } from 'vitest';
import { deviceProblems, healthOf } from '../../app/utils/device-health';

describe('the health of a device', () => {
  it('says nothing of a device within its limits', () => {
    expect(deviceProblems({ online: true, report: { cpu: 30, memory: 60, temperature: 55, disk: 40 } })).toEqual([]);
    expect(deviceProblems({ online: true, report: {} })).toEqual([]);
  });

  it('never blames a busy processor', () => {
    expect(deviceProblems({ online: true, report: { cpu: 100 } })).toEqual([]);
    expect(healthOf('cpu', 100)).toBeUndefined();
  });

  it('only calls a problem what is past its last limit', () => {
    expect(healthOf('disk', 85)).toBe('warning');
    expect(deviceProblems({ online: true, report: { disk: 85, temperature: 72 } })).toEqual([]);
    expect(deviceProblems({ online: true, report: { disk: 94, temperature: 81 } })).toEqual([
      { id: 'temperature', value: 81 },
      { id: 'disk', value: 94 },
    ]);
  });

  it('only says that a silent device is silent', () => {
    expect(deviceProblems({ online: false, report: { disk: 99 } })).toEqual([{ id: 'offline' }]);
  });
});
