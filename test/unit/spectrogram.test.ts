import { describe, expect, it } from 'vitest';
import { SAMPLE_RATE, spectrogramPixels } from '../../server/utils/spectrogram';

// Seeded noise: the same samples on every run.
const noise = (length: number, level: number) => {
  let seed = 1;
  return Float32Array.from({ length }, () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647 - 0.5) * level;
  });
};

describe('spectrogramPixels', () => {
  it('lights the row of a song over the background noise, and only while it lasts', () => {
    const samples = noise(SAMPLE_RATE * 2, 0.01);
    // A 3 kHz whistle during the second second.
    for (let i = SAMPLE_RATE; i < SAMPLE_RATE * 2; i++)
      samples[i]! += 0.3 * Math.sin((2 * Math.PI * 3000 * i) / SAMPLE_RATE);
    const grid = spectrogramPixels(samples)!;
    expect(grid.rows).toBe(256);

    const rowOf = (hertz: number) => grid.rows - 1 - Math.round((hertz / (SAMPLE_RATE / 2)) * grid.rows);
    const at = (row: number, column: number) => grid.pixels[row * grid.columns + column]!;
    const late = Math.floor(grid.columns * 0.75);
    const early = Math.floor(grid.columns * 0.25);
    expect(at(rowOf(3000), late)).toBeGreaterThan(200);
    expect(at(rowOf(3000), early)).toBeLessThan(40);
    expect(at(rowOf(6000), late)).toBeLessThan(40);
  });

  it('keeps a long visit within what a WebP image can hold', () => {
    // Just past the ~350 s that fill 16,383 columns, so that frames are gathered two by two: a longer sound only
    // gathers more of them, and takes seconds to compute.
    const grid = spectrogramPixels(new Float32Array(SAMPLE_RATE * 360))!;
    expect(grid.columns).toBeLessThanOrEqual(16_383);
    expect(grid.columns).toBeGreaterThan(16_383 / 2);
  });

  it('draws nothing from a sound shorter than one column', () => {
    expect(spectrogramPixels(new Float32Array(100))).toBeNull();
  });
});
