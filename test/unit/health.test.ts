import { H3 } from 'nitro/h3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import health from '../../server/routes/health';
import * as drizzle from '../../server/utils/drizzle';

const app = new H3().all('/health', health);

afterEach(() => vi.restoreAllMocks());

describe('the health route', () => {
  it('answers that all is well when the database can be read', async () => {
    const response = await app.request('/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('answers 503 when it cannot, without saying why', async () => {
    vi.spyOn(drizzle, 'useDrizzle').mockImplementation(() => {
      throw new Error('unable to open /data/db.sqlite');
    });
    const response = await app.request('/health');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'error' });
  });
});
