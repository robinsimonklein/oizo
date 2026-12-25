import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVENT_WINDOW_MS,
  favoriteChanged,
  MAX_EVENT_VISITS,
  modelChanged,
  onAppEvent,
  statusChanged,
  visitChange,
  visitsChanged,
} from '../../server/utils/events';
import { ingestDetection } from '../../server/utils/ingest';
import { dismissVisit } from '../../server/utils/visit-actions';
import type { AppEvent, VisitsEvent } from '../../shared/utils/events';
import { concernsVisit } from '../../shared/utils/events';
import { addAccount, detection, emptyDatabase, visits } from '../helpers';

let events: AppEvent[];
let stop: () => void;

beforeEach(() => {
  emptyDatabase();
  vi.useFakeTimers();
  events = [];
  stop = onAppEvent(event => events.push(event));
});

afterEach(() => {
  stop();
  // Closes the windows left open, so that the next test starts with none.
  vi.runAllTimers();
  vi.useRealTimers();
});

describe('events', () => {
  it('says at once that a visit changed', () => {
    visitsChanged(1, 7);

    expect(events).toEqual([{ type: 'visits', siteId: 1, visitIds: [7] }]);
  });

  it('says a favorite only to the account it is of', async () => {
    addAccount('robin');
    ingestDetection(detection('a', 0, 10));
    const [visit] = await visits();
    const own: AppEvent[] = [];
    const stopOwn = onAppEvent(event => own.push(event), 'robin');
    events = [];

    favoriteChanged('robin', visit!.id);
    stopOwn();

    expect(own).toEqual([{ type: 'visits', siteId: expect.any(Number), visitIds: [visit!.id] }]);
    expect(events).toEqual([]);
  });

  it('gathers the changes of a site within a window into one event', () => {
    visitsChanged(1, 7);
    visitsChanged(1, 7);
    visitsChanged(1, 8);
    expect(events).toHaveLength(1);

    vi.advanceTimersByTime(EVENT_WINDOW_MS);
    expect(events).toEqual([
      { type: 'visits', siteId: 1, visitIds: [7] },
      { type: 'visits', siteId: 1, visitIds: [7, 8] },
    ]);

    // Nothing changed during the window that followed: nothing more is said.
    vi.advanceTimersByTime(EVENT_WINDOW_MS);
    expect(events).toHaveLength(2);
  });

  it('does not hold back another site', () => {
    visitsChanged(1, 7);
    visitsChanged(2, 9);

    expect(events).toMatchObject([{ siteId: 1 }, { siteId: 2 }]);
  });

  it('names no visit when too many changed', () => {
    visitsChanged(1, 0);
    for (let id = 1; id <= MAX_EVENT_VISITS + 1; id++) visitsChanged(1, id);
    vi.advanceTimersByTime(EVENT_WINDOW_MS);

    expect(events.at(-1)).toEqual({ type: 'visits', siteId: 1, visitIds: [] });
    expect(concernsVisit(events.at(-1) as VisitsEvent, 1234)).toBe(true);
    expect(concernsVisit(events[0] as VisitsEvent, 1234)).toBe(false);
  });

  it('stops when nobody listens', () => {
    stop();
    visitsChanged(1, 7);

    expect(events).toEqual([]);
  });

  it('names the visit of an ingested detection', async () => {
    ingestDetection(detection('a', 0, null));

    const [visit] = await visits();
    // Its camera, seen for the first time, is announced too.
    expect(events).toMatchObject([{ type: 'cameras' }, { type: 'visits', visitIds: [visit!.id] }]);
  });

  it('means the whole site once any visit may have changed', () => {
    visitsChanged(1, 7);
    visitsChanged(1, null);
    visitsChanged(1, 8);
    vi.advanceTimersByTime(EVENT_WINDOW_MS);

    expect(events.at(-1)).toEqual({ type: 'visits', siteId: 1, visitIds: [] });
  });

  it('announces the site of a visit removed by hand', async () => {
    ingestDetection(detection('a', 0, 10));
    const [visit] = await visits();
    vi.advanceTimersByTime(EVENT_WINDOW_MS * 2);
    events = [];
    stop();
    stop = onAppEvent(event => events.push(event));

    const changed = visitChange(visit!.id);
    expect(dismissVisit(visit!.id)).toBeTruthy();
    changed();

    expect(await visits()).toEqual([]);
    expect(events).toMatchObject([{ type: 'visits', visitIds: [] }]);
  });

  it('says that the listener changed state, and that a download went on', () => {
    statusChanged();
    modelChanged();

    expect(events).toEqual([{ type: 'status' }, { type: 'model' }]);
  });
});
