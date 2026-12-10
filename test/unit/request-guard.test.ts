import { describe, expect, it } from 'vitest';
import { clientAddress, parseTrustedProxies } from '../../server/utils/client-ip';
import { isBodyLimitExempt, isCrossOrigin } from '../../server/utils/request-guard';

describe('client address', () => {
  it('ignores an X-Forwarded-For sent by the client when no proxy is trusted', () => {
    expect(clientAddress('192.168.1.20', '10.9.1.1', undefined)).toBe('192.168.1.20');
    expect(clientAddress('192.168.1.20', '10.9.2.1', parseTrustedProxies(''))).toBe('192.168.1.20');
    expect(clientAddress('::ffff:192.168.1.20', null, undefined)).toBe('192.168.1.20');
  });

  it('ignores the header when the connection does not come from a trusted proxy', () => {
    expect(clientAddress('192.168.1.20', '10.9.1.1', parseTrustedProxies('172.16.0.0/12'))).toBe('192.168.1.20');
  });

  it('takes the first untrusted address from the right behind trusted proxies', () => {
    const trusted = parseTrustedProxies('172.16.0.0/12, 10.0.0.1');
    expect(clientAddress('172.18.0.5', '203.0.113.7', trusted)).toBe('203.0.113.7');
    // A value forged by the client sits left of the address the proxy appended: it is never reached.
    expect(clientAddress('172.18.0.5', '10.9.1.1, 203.0.113.7', trusted)).toBe('203.0.113.7');
    expect(clientAddress('::ffff:172.18.0.5', '203.0.113.7, 10.0.0.1', trusted)).toBe('203.0.113.7');
  });

  it('keeps the proxy when the chain names nobody usable', () => {
    const trusted = parseTrustedProxies('172.16.0.0/12');
    expect(clientAddress('172.18.0.5', null, trusted)).toBe('172.18.0.5');
    expect(clientAddress('172.18.0.5', 'not-an-ip', trusted)).toBe('172.18.0.5');
  });

  it('ignores invalid entries', () => {
    expect(parseTrustedProxies('nope, 10.0.0.0/99')).toBeUndefined();
  });
});

describe('cross-origin writes', () => {
  const headers = (values: Record<string, string>) => new Headers({ host: 'oizo.local:3000', ...values });

  it('accepts reads from anywhere', () => {
    expect(isCrossOrigin('GET', headers({ origin: 'http://evil.local:8080' }), '')).toBe(false);
  });

  it('accepts writes from the application itself', () => {
    expect(isCrossOrigin('POST', headers({ origin: 'http://oizo.local:3000' }), '')).toBe(false);
    expect(
      isCrossOrigin('PUT', headers({ origin: 'https://oizo.example.org', 'x-forwarded-host': 'oizo.example.org' }), ''),
    ).toBe(false);
    expect(isCrossOrigin('DELETE', headers({ origin: 'https://oizo.example.org' }), 'https://oizo.example.org')).toBe(
      false,
    );
  });

  it('refuses writes from a sibling origin', () => {
    expect(isCrossOrigin('POST', headers({ origin: 'http://oizo.local:8080' }), '')).toBe(true);
    expect(isCrossOrigin('POST', headers({ origin: 'null' }), '')).toBe(true);
  });

  it('judges a request without Origin by Sec-Fetch-Site', () => {
    expect(isCrossOrigin('POST', headers({}), '')).toBe(false);
    expect(isCrossOrigin('POST', headers({ 'sec-fetch-site': 'same-origin' }), '')).toBe(false);
    expect(isCrossOrigin('POST', headers({ 'sec-fetch-site': 'same-site' }), '')).toBe(true);
  });

  it('only exempts the model upload from the body limit', () => {
    expect(isBodyLimitExempt('PUT', '/api/model')).toBe(true);
    expect(isBodyLimitExempt('POST', '/api/setup')).toBe(false);
  });
});
