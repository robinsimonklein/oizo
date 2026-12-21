import { describe, expect, it } from 'vitest';
import { passkeyName } from '../../shared/utils/passkey';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)';

describe('name of a new passkey', () => {
  it('tells the browser and the device', () => {
    expect(passkeyName(`${MAC} Chrome/143.0.0.0 Safari/537.36`)).toBe('Chrome · Mac');
    expect(
      passkeyName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.1 Safari/605.1.15'),
    ).toBe('Safari · Mac');
    expect(
      passkeyName(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari · iPhone');
    expect(
      passkeyName('Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36'),
    ).toBe('Chrome · Android');
    expect(passkeyName('Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0')).toBe(
      'Firefox · Linux',
    );
  });

  it('does not take Edge or Opera for Chrome', () => {
    expect(
      passkeyName(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
      ),
    ).toBe('Edge · Windows');
    expect(passkeyName(`${MAC} Chrome/143.0.0.0 Safari/537.36 OPR/125.0.0.0`)).toBe('Opera · Mac');
  });

  it('is empty when the browser says nothing known', () => {
    expect(passkeyName('curl/8.7.1')).toBe('');
  });
});
