import { describe, expect, it } from 'vitest';
import { liveStreamUrl } from '../../server/utils/live';

describe('adresse du direct', () => {
  it('passe par la websocket MSE de go2rtc, dans Frigate', () => {
    expect(liveStreamUrl('http://frigate.test:5000', 'mangeoire')).toBe(
      'ws://frigate.test:5000/live/mse/api/ws?src=mangeoire',
    );
    expect(liveStreamUrl('https://nvr.test/frigate/', 'jardin nord')).toBe(
      'wss://nvr.test/frigate/live/mse/api/ws?src=jardin+nord',
    );
  });

  it('n’existe pas sans Frigate', () => {
    expect(liveStreamUrl('', 'mangeoire')).toBeUndefined();
  });
});
