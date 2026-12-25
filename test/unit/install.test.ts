import { describe, expect, it } from 'vitest';
import { installGuide } from '../../shared/utils/install';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.1 Safari/605.1.15';
const PIXEL = 'Mozilla/5.0 (Linux; Android 16; Pixel 9';

describe('how a phone installs Oizo', () => {
  it('goes through the share menu on iPhone and iPad, whatever the browser', () => {
    expect(installGuide(`${IPHONE} Version/26.1 Mobile/15E148 Safari/604.1`, 5)).toBe('ios');
    expect(installGuide(`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 5)).toBe('ios');
    // An iPad says it is a Mac.
    expect(installGuide(MAC, 5)).toBe('ios');
  });

  it('goes through the browser menu on Android', () => {
    expect(installGuide(`${PIXEL}) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36`, 5)).toBe('android');
    expect(installGuide('Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 5)).toBe('android');
  });

  it('first leaves the browser of another application', () => {
    expect(installGuide(`${IPHONE} Mobile/15E148 Instagram 400.0.0`, 5)).toBe('ios-in-app');
    expect(installGuide(`${IPHONE} Mobile/15E148`, 5)).toBe('ios-in-app');
    expect(installGuide(`${PIXEL}; wv) AppleWebKit/537.36 Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36`, 5)).toBe(
      'android-in-app',
    );
  });

  it('is not offered on a computer', () => {
    expect(installGuide(MAC, 0)).toBeNull();
    expect(installGuide('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0', 0)).toBeNull();
    // A Windows laptop with a touch screen is still a computer.
    expect(
      installGuide('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0', 10),
    ).toBeNull();
  });
});
