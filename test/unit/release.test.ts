import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetRelease, releaseState } from '../../server/utils/release';
import { isNewerVersion } from '../../shared/utils/release';

const HOUR = 60 * 60 * 1000;
const release = (tag: string) => async () => Response.json({ tag_name: tag, html_url: 'https://example.org' });
const fetch = vi.fn<typeof globalThis.fetch>();

beforeEach(() => {
  forgetRelease();
  fetch.mockReset().mockImplementation(release('v0.18.0'));
  vi.stubGlobal('fetch', fetch);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('newer release', () => {
  it('compares versions by number, not as text', () => {
    expect(isNewerVersion('0.18.0', '0.17.1')).toBe(true);
    expect(isNewerVersion('0.17.10', '0.17.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '0.99.99')).toBe(true);
    expect(isNewerVersion('0.17.1', '0.17.1')).toBe(false);
    expect(isNewerVersion('0.17.1', '0.18.0')).toBe(false);
    expect(isNewerVersion('0.18.0-rc.1', '0.17.1')).toBe(false);
  });

  it('names the new version and links to its notes', async () => {
    expect(await releaseState('0.17.1')).toEqual({
      newer: { version: '0.18.0', url: 'https://github.com/robinsimonklein/oizo/releases/tag/v0.18.0' },
    });
    expect(await releaseState('0.18.0')).toEqual({ newer: null });
  });

  it('asks GitHub once every six hours, without saying which version runs', async () => {
    await Promise.all([releaseState('0.17.1'), releaseState('0.17.1')]);
    vi.advanceTimersByTime(6 * HOUR - 1);
    await releaseState('0.17.1');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fetch.mock.calls)).not.toContain('0.17.1');

    vi.advanceTimersByTime(1);
    await releaseState('0.17.1');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('stays silent when GitHub does not answer, and tries again an hour later', async () => {
    fetch.mockRejectedValueOnce(new Error('No internet'));
    expect(await releaseState('0.17.1')).toEqual({ newer: null });
    await releaseState('0.17.1');
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(HOUR);
    expect((await releaseState('0.17.1')).newer?.version).toBe('0.18.0');
  });

  it('keeps what it knew when a later check fails', async () => {
    await releaseState('0.17.1');
    vi.advanceTimersByTime(6 * HOUR);
    fetch.mockResolvedValueOnce(new Response('', { status: 403 }));
    expect((await releaseState('0.17.1')).newer?.version).toBe('0.18.0');
  });

  it('ignores a tag that is not a version', async () => {
    fetch.mockImplementation(release('nightly'));
    expect(await releaseState('0.17.1')).toEqual({ newer: null });
  });
});
