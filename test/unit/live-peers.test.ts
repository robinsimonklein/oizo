import { describe, expect, it } from 'vitest';
import {
  isLiveRequest,
  MAX_LIVE_PER_USER,
  MAX_LIVE_TOTAL,
  releaseLive,
  reserveLive,
} from '../../server/utils/live-peers';

describe('live views', () => {
  it('bounds the live views of an account', () => {
    for (let i = 0; i < MAX_LIVE_PER_USER; i++) expect(reserveLive('alice')).toBe(true);
    expect(reserveLive('alice')).toBe(false);
    expect(reserveLive('bob')).toBe(true);
    releaseLive('alice');
    expect(reserveLive('alice')).toBe(true);
    for (let i = 0; i < MAX_LIVE_PER_USER; i++) releaseLive('alice');
    releaseLive('bob');
  });

  it('bounds the live views of the instance', () => {
    const users = Array.from({ length: MAX_LIVE_TOTAL }, (_, i) => `user-${i}`);
    for (const user of users) expect(reserveLive(user)).toBe(true);
    expect(reserveLive('one-more')).toBe(false);
    for (const user of users) releaseLive(user);
    expect(reserveLive('one-more')).toBe(true);
    releaseLive('one-more');
  });

  it('only forwards the codec request to go2rtc', () => {
    expect(isLiveRequest('{"type":"mse","value":"avc1.640029"}')).toBe(true);
    expect(isLiveRequest('{"type":"webrtc/offer","value":"x"}')).toBe(false);
    expect(isLiveRequest('not json')).toBe(false);
    expect(isLiveRequest(JSON.stringify({ type: 'mse', value: 'a'.repeat(2000) }))).toBe(false);
  });
});
