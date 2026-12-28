import { H3Event } from 'nitro/h3';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import run from '../../server/api/jobs/[name]/run.post';
import { siteTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { errorMessage } from '../../server/utils/i18n';
import { reportFailure, resetJobs, trackJob } from '../../server/utils/jobs';
import { getSettings } from '../../server/utils/settings';
import { emptyDatabase } from '../helpers';

const { runTask } = vi.hoisted(() => ({ runTask: vi.fn(async () => ({ result: 0 })) }));
vi.mock('nitro/task', () => ({ runTask }));
vi.stubGlobal('requireAdmin', async () => {});
vi.stubGlobal('getSettings', getSettings);
vi.stubGlobal('errorMessage', errorMessage);

const start = async (name: string, retry: boolean) => {
  const event = new H3Event(
    new Request(`http://localhost/api/jobs/${name}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ retry }),
    }),
  );
  event.context.params = { name };
  return run(event);
};

const placeSite = () =>
  useDrizzle()
    .insert(siteTable)
    .values({ name: 'Garden', type: 'feeder', latitude: 48, longitude: 2, createdAt: new Date() })
    .run();

beforeEach(() => {
  emptyDatabase();
  resetJobs();
  runTask.mockClear();
  placeSite();
});

describe('starting a job by hand', () => {
  it('starts it, or tries again one that failed', async () => {
    expect(await start('weather', false)).toEqual({ started: true });
    await trackJob('weather', () => reportFailure(new Error('No answer')));
    expect(await start('weather', true)).toEqual({ started: true });
    expect(runTask).toHaveBeenCalledTimes(2);
  });

  it('does not try again a job that went well since the failure shown', async () => {
    await trackJob('weather', () => reportFailure(new Error('No answer')));
    await trackJob('weather', () => 1);
    expect(await start('weather', true)).toEqual({ started: false });
    expect(runTask).not.toHaveBeenCalled();
  });

  it('starts neither a job already running nor one that has nothing to do', async () => {
    const { promise, resolve } = Promise.withResolvers<number>();
    const running = trackJob('weather', () => promise);
    expect(await start('weather', false)).toEqual({ started: false });
    resolve(1);
    await running;

    expect(await start('weather-stations', false)).toEqual({ started: false });
    expect(runTask).not.toHaveBeenCalled();
  });

  it('refuses the purge and the notifications', async () => {
    await expect(start('purge', false)).rejects.toMatchObject({ status: 400 });
    await expect(start('notify', false)).rejects.toMatchObject({ status: 400 });
  });
});
