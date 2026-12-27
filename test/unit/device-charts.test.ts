import { describe, expect, it } from 'vitest';
import { chartTimes } from '../../app/utils/device-charts';

const MINUTE = 60_000;
const now = Date.UTC(2026, 11, 27, 12, 0, 20);
const ago = (minutes: number) => Date.UTC(2026, 11, 27, 12) - minutes * MINUTE;

describe('the times of a chart', () => {
  it('span the whole hour from the first measure on', () => {
    const times = chartTimes([ago(0)], 1, now);
    expect(times).toHaveLength(60);
    expect(times[0]).toBe(ago(59));
    expect(times.at(-1)).toBe(ago(0));
  });

  it('are as many as the slices of the span', () => {
    expect(chartTimes([ago(0)], 24, now)).toHaveLength(288);
    expect(chartTimes([ago(0)], 168, now)).toHaveLength(336);
  });

  it('close a hole too short for the device to be offline, and keep a longer one', () => {
    const times = chartTimes([ago(20), ago(17), ago(5), ago(0)], 1, now);
    expect(times).not.toContain(ago(18));
    expect(times).toContain(ago(10));
  });

  it('wait for the measure of the current slice, but show a device that went silent', () => {
    expect(chartTimes([ago(1)], 1, now).at(-1)).toBe(ago(1));
    expect(chartTimes([ago(5)], 24, now).at(-1)).toBe(ago(5));
    expect(chartTimes([ago(10)], 24, now).at(-1)).toBe(ago(0));
    expect(chartTimes([ago(30)], 1, now).at(-1)).toBe(ago(0));
  });

  it("follow the server's clock when it is ahead", () => {
    expect(chartTimes([ago(-2)], 1, now).at(-1)).toBe(ago(-2));
  });
});
