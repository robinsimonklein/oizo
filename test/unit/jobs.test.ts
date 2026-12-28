import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { camerasUnreachable, forgetCameras, isCameraOnline, recordCameras } from '../../server/utils/camera-state';
import { JOBS_WINDOW_MS, onAppEvent } from '../../server/utils/events';
import { IDENTIFY_DELAY_MS, identifySoon } from '../../server/utils/identify-soon';
import { ingestDetection } from '../../server/utils/ingest';
import { jobNeeds } from '../../server/utils/job-needs';
import { isJobRunning, jobStatuses, nextRun, reportFailure, resetJobs, trackJob } from '../../server/utils/jobs';
import { siteTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { purgeOldVisits } from '../../server/utils/retention';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { refreshWeather } from '../../server/utils/weather';
import type { AppEvent } from '../../shared/utils/events';
import { at, detection, emptyDatabase } from '../helpers';

const { identifyPending } = vi.hoisted(() => ({ identifyPending: vi.fn(async () => 1) }));
vi.mock('../../server/utils/identification', () => ({ identifyPending }));
vi.mock('../../server/utils/classifier', () => ({ hasModel: () => true }));

let events: AppEvent[];
let stop: () => void;

beforeEach(() => {
  emptyDatabase();
  resetJobs();
  forgetCameras();
  identifyPending.mockReset().mockResolvedValue(1);
  vi.useFakeTimers();
  events = [];
  stop = onAppEvent(event => events.push(event));
});

afterEach(() => {
  stop();
  vi.runAllTimers();
  vi.useRealTimers();
});

const statusOf = (name: string) => jobStatuses().find(job => job.name === name);

describe('jobs', () => {
  it('says that a job runs, then how it went, in one event when it is quick', async () => {
    const run = trackJob('weather', async () => 3);
    expect(statusOf('weather')).toMatchObject({ running: true, last: null });

    expect(await run).toBe(3);
    expect(statusOf('weather')).toMatchObject({ running: false, last: { error: null } });
    vi.advanceTimersByTime(JOBS_WINDOW_MS);
    expect(events).toEqual([{ type: 'jobs' }]);
  });

  it('keeps why a job failed, and throws it again', async () => {
    await expect(
      trackJob('weather', () => {
        throw new Error('No answer');
      }),
    ).rejects.toThrow('No answer');

    expect(statusOf('weather')).toMatchObject({ running: false, last: { error: 'No answer' } });
  });

  it('counts as failed a run of which a part failed, with each reason once, and lets it go on', async () => {
    const result = await trackJob('weather', async () => {
      reportFailure(new Error('Open-Meteo answered 503'), 'Garden');
      await Promise.resolve();
      reportFailure(new Error('Open-Meteo answered 503'), 'Garden');
      reportFailure(new TypeError('fetch failed'), 'Balcony');
      return 3;
    });
    expect(result).toBe(3);
    expect(statusOf('weather')?.last?.error).toBe(
      'Garden: Open-Meteo answered with an error (503) · Balcony: no answer',
    );
  });

  it('remembers the last failure once the job goes well again', async () => {
    await trackJob('weather', () => reportFailure(new Error('No answer')));
    await trackJob('weather', () => 1);
    expect(statusOf('weather')).toMatchObject({ last: { error: null }, lastFailure: { error: 'No answer' } });
  });

  it('keeps apart the failures of two jobs that run together, and those outside of a job', async () => {
    const { promise, resolve } = Promise.withResolvers<number>();
    const weather = trackJob('weather', async () => {
      await promise;
      reportFailure(new Error('No weather'));
    });
    const media = trackJob('media', () => promise);
    reportFailure(new Error('Nobody listens'));
    resolve(1);
    await Promise.all([weather, media]);

    expect(statusOf('weather')?.last?.error).toBe('No weather');
    expect(statusOf('media')?.last?.error).toBeNull();
  });

  it('fails when the weather of a site cannot be read', async () => {
    useDrizzle()
      .insert(siteTable)
      .values({ name: 'Garden', type: 'feeder', latitude: 48, longitude: 2, createdAt: new Date() })
      .run();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    await trackJob('weather', () => refreshWeather());
    vi.unstubAllGlobals();
    expect(statusOf('weather')?.last?.error).toBe('Garden: Open-Meteo answered with an error (503)');
  });

  it('says when the clock starts a job next', () => {
    const next = (name: Parameters<typeof nextRun>[0], hour: number, minute: number) => {
      const date = new Date(nextRun(name, new Date(2026, 0, 10, hour, minute, 30))!);
      return [date.getDate(), date.getHours(), date.getMinutes()];
    };
    expect(next('identify', 18, 20)).toEqual([10, 18, 21]);
    expect(next('weather', 18, 20)).toEqual([10, 18, 30]);
    expect(next('weather', 23, 50)).toEqual([11, 0, 0]);
    expect(next('reserve', 18, 1)).toEqual([10, 18, 2]);
    expect(next('visit-gap', 18, 7)).toEqual([10, 19, 7]);
    expect(next('purge', 3, 0)).toEqual([10, 4, 15]);
    expect(next('purge', 18, 0)).toEqual([11, 4, 15]);
    expect(nextRun('backfill')).toBeNull();
  });

  it('says what a job lacks to have anything to do', () => {
    saveSettings({ frigateUrl: '' });
    expect(jobNeeds()).toMatchObject({ media: 'frigate', weather: 'position', 'weather-stations': 'station' });
    expect(jobNeeds().monitor).toBeUndefined();
  });

  it('never runs a job twice at once', async () => {
    const { promise, resolve } = Promise.withResolvers<number>();
    const second = vi.fn(() => 2);
    const first = trackJob('media', () => promise);
    const again = trackJob('media', second);
    resolve(1);

    expect(await Promise.all([first, again])).toEqual([1, 1]);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('identification of a bird that left', () => {
  it('waits for the recording, and takes birds that leave together at once', async () => {
    identifySoon();
    await vi.advanceTimersByTimeAsync(IDENTIFY_DELAY_MS - 1);
    identifySoon();
    await vi.advanceTimersByTimeAsync(IDENTIFY_DELAY_MS - 1);
    expect(identifyPending).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(identifyPending).toHaveBeenCalledTimes(1);
  });

  it('runs again after a run already in progress, which does not know the bird', async () => {
    const { promise, resolve } = Promise.withResolvers<number>();
    identifyPending.mockReturnValueOnce(promise);
    identifySoon();
    await vi.advanceTimersByTimeAsync(IDENTIFY_DELAY_MS);
    expect(isJobRunning('identify')).toBe(true);

    identifySoon();
    await vi.advanceTimersByTimeAsync(IDENTIFY_DELAY_MS);
    expect(identifyPending).toHaveBeenCalledTimes(1);

    resolve(1);
    await vi.advanceTimersByTimeAsync(IDENTIFY_DELAY_MS);
    expect(identifyPending).toHaveBeenCalledTimes(2);
  });
});

describe('state of the cameras', () => {
  it('only speaks when a camera goes silent or comes back', () => {
    expect(isCameraOnline('feeder')).toBeNull();

    recordCameras([{ name: 'feeder', fps: 5 }]);
    recordCameras([{ name: 'feeder', fps: 4.9 }]);
    expect(isCameraOnline('feeder')).toBe(true);
    expect(events).toHaveLength(1);

    recordCameras([{ name: 'feeder', fps: 0 }]);
    expect(isCameraOnline('feeder')).toBe(false);
    expect(events).toEqual([{ type: 'cameras' }, { type: 'cameras' }]);
  });

  it('holds every camera for silent while Frigate does not answer', () => {
    recordCameras([{ name: 'feeder', fps: 5 }]);
    camerasUnreachable();
    camerasUnreachable();

    expect(isCameraOnline('feeder')).toBe(false);
    expect(events).toHaveLength(2);
  });

  it('announces a camera seen for the first time', () => {
    ingestDetection(detection('a', 0, 10));
    ingestDetection(detection('b', 20, 30));

    expect(events.filter(event => event.type === 'cameras')).toHaveLength(1);
  });
});

describe('purge', () => {
  it('announces the sites once old visits are gone', () => {
    ingestDetection(detection('a', 0, 10));
    vi.runAllTimers();
    events = [];
    saveSettings({ retentionDays: 7 });

    expect(purgeOldVisits(at(10 * 24 * 3600).getTime())).toBe(1);
    expect(events).toMatchObject([{ type: 'visits', visitIds: [] }]);
    saveSettings({ retentionDays: 0 });
    resetSettingsCache();
  });
});
