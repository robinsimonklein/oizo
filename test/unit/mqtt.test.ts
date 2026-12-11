import { describe, expect, it } from 'vitest';
import { backfillRetryDelay, brokerOptions } from '../../server/utils/mqtt';

describe('replay of Frigate history', () => {
  it('waits longer after each failure, five minutes at most', () => {
    expect([1, 2, 3, 4].map(backfillRetryDelay)).toEqual([5_000, 10_000, 20_000, 40_000]);
    expect(backfillRetryDelay(20)).toBe(5 * 60_000);
  });
});

describe('broker address', () => {
  it('gives the protocol, host and port', () => {
    expect(brokerOptions('mqtt://mosquitto:1883')).toEqual({ protocol: 'mqtt', host: 'mosquitto', port: 1883 });
    expect(brokerOptions('mqtts://broker.example')).toEqual({ protocol: 'mqtts', host: 'broker.example' });
    expect(brokerOptions('mqtt://[::1]:1883')).toMatchObject({ host: '::1', port: 1883 });
  });

  it('keeps the path of a WebSocket address, and the account written in it', () => {
    expect(brokerOptions('wss://user:p%40ss@broker.example/mqtt?x=1')).toEqual({
      protocol: 'wss',
      host: 'broker.example',
      path: '/mqtt?x=1',
      username: 'user',
      password: 'p@ss',
    });
  });
});
