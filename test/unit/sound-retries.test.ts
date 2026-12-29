import { beforeEach, describe, expect, it, vi } from 'vitest';
import { visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { giveAnotherTry, pendingRetries } from '../../server/utils/retries';
import { saveSettings } from '../../server/utils/settings';
import { analyzePendingSounds } from '../../server/utils/sound-analysis';
import { at, detection, emptyDatabase } from '../helpers';

const { withVisitVideo } = vi.hoisted(() => ({ withVisitVideo: vi.fn() }));
vi.mock('../../server/utils/spectrogram', () => ({ readSound: vi.fn() }));
vi.mock('../../server/utils/visit-video', () => ({ withVisitVideo }));
vi.mock('../../server/utils/sound-model', async original => ({
  ...(await original<typeof import('../../server/utils/sound-model')>()),
  hasSoundModel: () => true,
}));

const NOW = at(100_000).getTime();
const visits = () => useDrizzle().select().from(visitTable).orderBy(visitTable.startedAt).all();

beforeEach(() => {
  emptyDatabase();
  saveSettings({ frigateUrl: 'http://frigate.test:5000', saveClips: false });
  // Two visits, the latest listened to first.
  ingestDetection(detection('old', 0, 10, { hasSnapshot: false }));
  ingestDetection(detection('recent', 50_000, 50_010, { hasSnapshot: false }));
  withVisitVideo.mockReset();
});

describe('listening to the visits when one fails', () => {
  it('goes on with the others, and comes back to it later', async () => {
    const unreadable = visits()[1]!.id;
    withVisitVideo.mockImplementation(async ({ id }: { id: number }) => {
      if (id === unreadable) throw new Error('Invalid data found when processing input');
      return [];
    });

    expect(await analyzePendingSounds(NOW)).toBe(1);
    expect(visits().map(visit => [!!visit.soundModel, visit.soundAttempts])).toEqual([
      [true, 0],
      [false, 1],
    ]);

    // Not before its time, unless asked by hand.
    await analyzePendingSounds(NOW + 1000);
    expect(withVisitVideo).toHaveBeenCalledTimes(2);
    expect(pendingRetries('sound', NOW)).toEqual({ retrying: 1, abandoned: 0 });
    giveAnotherTry('sound', NOW);
    withVisitVideo.mockResolvedValue([]);
    expect(await analyzePendingSounds(NOW + 1000)).toBe(1);
    expect(pendingRetries('sound', NOW)).toEqual({ retrying: 0, abandoned: 0 });
  });

  it('waits without counting a try when Frigate cannot be reached', async () => {
    withVisitVideo.mockRejectedValue(new TypeError('fetch failed'));
    expect(await analyzePendingSounds(NOW)).toBe(0);
    expect(withVisitVideo).toHaveBeenCalledTimes(1);
    expect(visits().every(visit => visit.soundAttempts === 0)).toBe(true);
  });

  it('counts a video Frigate refuses, not one its proxy cannot give', async () => {
    const refuse = (status: number) =>
      withVisitVideo.mockImplementation(
        async (_visit, _task, { refused }: { refused: (_status: number) => void }) => void refused(status),
      );
    refuse(502);
    await analyzePendingSounds(NOW);
    expect(visits()[1]!.soundAttempts).toBe(0);
    refuse(500);
    await analyzePendingSounds(NOW);
    expect(visits().map(visit => visit.soundAttempts)).toEqual([1, 1]);
  });
});
