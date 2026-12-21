import { describe, expect, it } from 'vitest';
import { devTrustedOrigins, passkeyHost } from '../../server/utils/passkeys';

describe('host of the passkeys', () => {
  it('is the host of the public address, without its port', () => {
    expect(passkeyHost('https://oizo.example.org')).toBe('oizo.example.org');
    expect(passkeyHost('https://oizo.example.org:8443/')).toBe('oizo.example.org');
  });

  it('is localhost without a public address, or with one that is not a URL', () => {
    expect(passkeyHost('')).toBe('localhost');
    expect(passkeyHost('oizo.example.org')).toBe('localhost');
  });
});

describe('origins trusted in dev', () => {
  it('is the same localhost address over the other scheme', () => {
    expect(devTrustedOrigins('http://localhost:3000')).toEqual(['https://localhost:3000']);
    expect(devTrustedOrigins('https://localhost:3000/')).toEqual(['http://localhost:3000']);
    expect(devTrustedOrigins('http://localhost')).toEqual(['https://localhost']);
  });

  it('is nothing for another host or without a public address', () => {
    expect(devTrustedOrigins('https://oizo.example.org')).toEqual([]);
    expect(devTrustedOrigins('http://127.0.0.1:3000')).toEqual([]);
    expect(devTrustedOrigins('')).toEqual([]);
  });
});
