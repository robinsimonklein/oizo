import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { camerasUnreachable, forgetCameras, isCameraOnline, recordCameras } from '../../server/utils/camera-state';
import { JOBS_WINDOW_MS, onAppEvent } from '../../server/utils/events';
import { IDENTIFY_DELAY_MS, identifySoon } from '../../server/utils/identify-soon';
import { ingestDetection } from '../../server/utils/ingest';
import { isJobRunning, jobStatuses, resetJobs, trackJob } from '../../server/utils/jobs';
import { purgeOldVisits } from '../../server/utils/retention';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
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
