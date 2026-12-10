import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { type BannerInfo, bannerMessage as coloured, listenAddress, safeUrl } from '../../server/utils/banner';

// Colours depend on the terminal (forced on in CI): compared without them.
const bannerMessage = (info: BannerInfo) => stripVTControlCharacters(coloured(info));

const INFO: BannerInfo = {
  version: '0.4.0',
  mode: 'production',
  node: '24.1.0',
  address: 'http://0.0.0.0:3000',
  database: '/data/db.sqlite',
  media: '/data/media',
  cache: '/data/cache',
  mqttUrl: 'mqtt://frigate:s3cret@broker.local:1883',
  topic: 'frigate/events',
  frigateUrl: 'http://frigate.local:5000/?token=abc',
  readOnly: true,
  readOnlyLocked: true,
  model: 'default',
  modelReady: true,
  setupNeeded: false,
};

describe('startup banner', () => {
  it('never shows credentials, query strings or fragments', () => {
    expect(safeUrl('mqtt://user:pass@broker:1883')).toBe('mqtt://broker:1883');
    expect(safeUrl('https://oizo.example.org/app/?key=1#x')).toBe('https://oizo.example.org/app');
    expect(safeUrl('not a url with password')).toBe('(invalid address)');
    expect(safeUrl('')).toBe('');

    const message = bannerMessage({ ...INFO, publicUrl: 'https://admin:pw@oizo.example.org' });
    expect(message).not.toMatch(/s3cret|pass|pw|token|abc/);
    expect(message).toContain('mqtt://broker.local:1883');
    expect(message).toContain('https://oizo.example.org');
  });

  it('lists the address, folders, connections and model', () => {
    const message = bannerMessage(INFO);
    for (const text of ['http://0.0.0.0:3000', '/data/db.sqlite', '/data/media', '/data/cache', 'frigate/events'])
      expect(message).toContain(text);
    expect(message).toContain('read-only (OIZO_FRIGATE_READ_ONLY)');
    expect(message).toContain('default · ready');
    expect(message).not.toContain('/setup');
  });

  it('says what is missing', () => {
    const message = bannerMessage({ ...INFO, mqttUrl: '', frigateUrl: '', modelReady: false, setupNeeded: true });
    expect(message).toMatch(/MQTT\s+not configured/);
    expect(message).toMatch(/Frigate\s+not configured/);
    expect(message).toContain('default · missing');
    expect(message).toContain('open /setup');
  });

  it('reads the listening address like Nitro', () => {
    expect(listenAddress({})).toBe('http://0.0.0.0:3000');
    expect(listenAddress({ HOST: '127.0.0.1', PORT: '8080' })).toBe('http://127.0.0.1:8080');
    expect(listenAddress({ NITRO_PORT: '4000', PORT: '8080', NITRO_HOST: '::' })).toBe('http://[::]:4000');
  });
});
