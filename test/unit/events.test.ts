import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_WINDOW_MS, MAX_EVENT_VISITS, onAppEvent, visitsChanged } from '../../server/utils/events';
import { ingestDetection } from '../../server/utils/ingest';
import type { VisitsEvent } from '../../shared/utils/events';
import { concernsVisit } from '../../shared/utils/events';
import { detection, emptyDatabase, visits } from '../helpers';

let events: VisitsEvent[];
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

    expect(events.map(event => event.siteId)).toEqual([1, 2]);
  });

  it('names no visit when too many changed', () => {
    visitsChanged(1, 0);
    for (let id = 1; id <= MAX_EVENT_VISITS + 1; id++) visitsChanged(1, id);
    vi.advanceTimersByTime(EVENT_WINDOW_MS);

    expect(events.at(-1)).toEqual({ type: 'visits', siteId: 1, visitIds: [] });
    expect(concernsVisit(events.at(-1)!, 1234)).toBe(true);
    expect(concernsVisit(events[0]!, 1234)).toBe(false);
  });

  it('stops when nobody listens', () => {
    stop();
    visitsChanged(1, 7);

    expect(events).toEqual([]);
  });

  it('names the visit of an ingested detection', async () => {
    ingestDetection(detection('a', 0, null));

    const [visit] = await visits();
    expect(events).toMatchObject([{ type: 'visits', visitIds: [visit!.id] }]);
  });
});
