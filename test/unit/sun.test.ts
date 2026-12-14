import { describe, expect, it } from 'vitest';
import { skyLight, sunAltitude, sunDay } from '../../shared/utils/sun';

// Uplengen, 9 December 2026: the sun rises at about 8:35 and culminates near 13.5°.
const POSITION = { latitude: 53.3053, longitude: 7.7365 };
const altitude = (at: string) => sunAltitude(new Date(at), POSITION.latitude, POSITION.longitude);

describe('sunAltitude', () => {
  it('is near zero at sunrise, positive at noon and negative at night', () => {
    const { sunrise } = sunDay(new Date('2026-12-09T12:00:00'), POSITION.latitude, POSITION.longitude)!;
    expect(Math.abs(sunAltitude(sunrise, POSITION.latitude, POSITION.longitude))).toBeLessThan(1.5);
    expect(altitude('2026-12-09T12:30:00')).toBeGreaterThan(10);
    expect(altitude('2026-12-09T23:00:00')).toBeLessThan(-30);
  });
});

describe('skyLight', () => {
  it('is dark at night and gone once the sun is high', () => {
    expect(skyLight(-20, true)).toBeNull();
    expect(skyLight(-12, true)).toBeNull();
    expect(skyLight(10, false)).toBeNull();
    expect(skyLight(40, false)).toBeNull();
  });

  it('is strongest as the sun reaches the horizon, in the sky colors', () => {
    expect(skyLight(-1, true)).toMatchObject({ horizon: 'var(--sky-amber)', upper: 'var(--sky-blue)', strength: 1 });
    expect(skyLight(-5, true)!.strength).toBeLessThan(1);
    expect(skyLight(7, true)!.strength).toBeLessThan(skyLight(2, true)!.strength);
  });

  it('mixes the colors between two heights', () => {
    expect(skyLight(-3.5, true)!.horizon).toBe('color-mix(in oklab, var(--sky-ember), var(--sky-amber) 50%)');
  });

  it('puts more rose between the horizon and the sky at dawn than at dusk', () => {
    expect(skyLight(-1, true)!.middle).toContain('var(--sky-rose) 60%');
    expect(skyLight(-1, false)!.middle).toContain('var(--sky-rose) 21%');
  });
});
