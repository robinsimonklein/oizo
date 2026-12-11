import { describe, expect, it } from 'vitest';
import { backfillRetryDelay } from '../../server/utils/mqtt';

describe('replay of Frigate history', () => {
  it('waits longer after each failure, five minutes at most', () => {
    expect([1, 2, 3, 4].map(backfillRetryDelay)).toEqual([5_000, 10_000, 20_000, 40_000]);
    expect(backfillRetryDelay(20)).toBe(5 * 60_000);
  });
});
