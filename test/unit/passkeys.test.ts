import { describe, expect, it } from 'vitest';
import { passkeyHost } from '../../server/utils/passkeys';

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
